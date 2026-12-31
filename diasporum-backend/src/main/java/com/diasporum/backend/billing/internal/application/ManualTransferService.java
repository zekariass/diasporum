package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.internal.domain.BillingModels.PaymentProofView;
import com.diasporum.backend.billing.internal.domain.TransferBank;
import com.diasporum.backend.billing.internal.domain.TransferCheck;
import com.diasporum.backend.billing.internal.domain.TransferCheck.Expected;
import com.diasporum.backend.billing.internal.domain.TransferCheck.Receipt;
import com.diasporum.backend.billing.internal.domain.TransferCheck.Verdict;
import com.diasporum.backend.billing.internal.infrastructure.integration.ManualPaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.integration.ManualPaymentProvider.TransferAccount;
import com.diasporum.backend.billing.internal.infrastructure.integration.VeritasClient;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/**
 * Manual transfer: the member pays into one of Diasporum's accounts and enters the reference from
 * the receipt. The receipt is looked up right away (veritas.et) and settles the payment when it
 * matches; otherwise the proof waits in the admin queue, and one that was not found is looked up
 * again a few times. Without a veritas.et key every transfer goes to the queue.
 */
@Service
public class ManualTransferService {

    private static final Logger log = LoggerFactory.getLogger(ManualTransferService.class);
    private static final int MAX_CHECKS = 6;
    private static final List<String> CHECKED_BANKS = Arrays.stream(TransferBank.values()).map(Enum::name).toList();

    private final BillingCheckoutService checkout;
    private final BillingPurchaseRepository purchases;
    private final BillingOrderFulfilment fulfilment;
    private final VeritasClient veritas;
    private final PaymentsApi payments;
    private final TaxonomyApi taxonomy;
    private final ObjectMapper mapper;
    private final TransactionTemplate tx;

    public ManualTransferService(BillingCheckoutService checkout, BillingPurchaseRepository purchases,
            BillingOrderFulfilment fulfilment, VeritasClient veritas, PaymentsApi payments,
            TaxonomyApi taxonomy, ObjectMapper mapper, TransactionTemplate tx) {
        this.checkout = checkout;
        this.purchases = purchases;
        this.fulfilment = fulfilment;
        this.veritas = veritas;
        this.payments = payments;
        this.taxonomy = taxonomy;
        this.mapper = mapper;
        this.tx = tx;
    }

    /** {@code status}: VERIFIED (paid) or PENDING; {@code check} says why it is pending, when known. */
    public record Submission(UUID id, String status, String check) {
    }

    public record ProofState(String status, String check, String bank, String reference, String rejectionReason) {
    }

    /** What the member needs to make a transfer, and where it stands. {@code status} is the payment's. */
    public record TransferView(UUID paymentId, String status, BigDecimal amount, String currencyCode,
            String paymentReference, List<Map<String, Object>> accounts, ProofState proof) {
    }

    public TransferView view(UUID userId, UUID paymentId) {
        var payment = purchases.payment(paymentId)
                .filter(p -> ManualPaymentProvider.PROVIDER_KEY.equals(p.providerKey()));
        var order = payment.map(p -> p.orderId()).flatMap(purchases::order)
                .filter(o -> userId.equals(o.userId()));
        if (order.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "BILLING_PAYMENT_NOT_FOUND");
        }
        return new TransferView(paymentId, payment.get().status(), payment.get().amount(),
                payment.get().currencyCode(), ManualPaymentProvider.reference(paymentId),
                accounts(order.get().countryId()).stream().map(TransferAccount::details).toList(),
                purchases.latestProof(paymentId).map(p -> new ProofState(p.status(), p.checkStatus(), p.bank(),
                        p.proofReference(), p.rejectionReason())).orElse(null));
    }

    public Submission submit(UUID userId, UUID paymentId, String reference, UUID mediaObjectId, String notes,
            String bank, String payerDetail) {
        UUID proofId = checkout.submitPaymentProof(userId, paymentId, reference(bank, reference), mediaObjectId,
                notes, bank, payerDetail);
        check(proofId);
        PaymentProofView proof = purchases.proof(proofId).orElseThrow();
        return new Submission(proofId, proof.status(), proof.checkStatus());
    }

    /** Looks the receipt up once; a proof that cannot be checked automatically is left as it is. */
    public PaymentProofView check(UUID proofId) {
        PaymentProofView proof = purchases.proof(proofId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "BILLING_PROOF_NOT_FOUND"));
        Optional<TransferBank> bank = TransferBank.of(proof.bank());
        if (!veritas.configured() || bank.isEmpty() || proof.proofReference() == null
                || !"PENDING".equals(proof.status())) {
            return proof;
        }
        var order = purchases.payment(proof.paymentId()).map(p -> p.orderId()).flatMap(purchases::order);
        Optional<TransferAccount> account = order.flatMap(o -> account(o.countryId(), bank.get()));
        if (account.isEmpty()) {
            purchases.recordProofCheck(proofId, TransferCheck.UNAVAILABLE, "No receiving account is set for this bank.",
                    null);
            return purchases.proof(proofId).orElseThrow();
        }
        Receipt receipt = null;
        Verdict verdict;
        try {
            receipt = lookUp(bank.get(), proof, account.get());
            verdict = receipt == null
                    ? new Verdict(TransferCheck.NOT_FOUND, "The bank has no receipt with this reference.")
                    : TransferCheck.compare(receipt, new Expected(proof.amount(), proof.currencyCode(),
                            account.get().accountName(), account.get().accountNumber(), startedAt(proof)));
        } catch (VeritasClient.UnavailableException e) {
            log.warn("Transfer proof {} not checked: {}", proofId, e.getMessage());
            verdict = new Verdict(TransferCheck.UNAVAILABLE, "The checking service did not answer.");
        }
        if (verdict.verified()) {
            verdict = settle(proof, settledReference(bank.get(), receipt.reference()));
        }
        purchases.recordProofCheck(proofId, verdict.status(), verdict.detail(),
                receipt == null ? null : receipt.reference());
        return purchases.proof(proofId).orElseThrow();
    }

    /** The receipt found while a member waits can still be on its way: ask again for a while. */
    @Scheduled(fixedDelayString = "${diasporum.billing.provider-reconcile-interval:PT5M}",
            initialDelayString = "${diasporum.billing.provider-reconcile-interval:PT5M}")
    public void recheck() {
        if (!veritas.configured()) {
            return;
        }
        for (UUID proofId : purchases.proofsToRecheck(CHECKED_BANKS, MAX_CHECKS, 50)) {
            try {
                check(proofId);
            } catch (RuntimeException e) {
                log.warn("Transfer proof {} not checked: {}", proofId, e.toString());
            }
        }
    }

    private Verdict settle(PaymentProofView proof, String settledReference) {
        try {
            tx.executeWithoutResult(status -> {
                // The payment row is the lock: an admin may be deciding on the same transfer.
                purchases.paymentForUpdate(proof.paymentId());
                if (purchases.verifyProofAutomatically(proof.id(), settledReference) == 0) {
                    return;
                }
                fulfilment.settle(proof.paymentId());
                purchases.audit(null, "BILLING_PAYMENT_PROOF_VERIFIED", "BILLING_PAYMENT_PROOF", proof.id(),
                        BillingSubscriptionService.json("paymentId", proof.paymentId().toString(),
                                "settledReference", settledReference, "checkedBy", "veritas.et"));
            });
            return new Verdict(TransferCheck.VERIFIED, null);
        } catch (DuplicateKeyException e) {
            if (!String.valueOf(e.getMessage()).contains("settled_reference")) {
                throw e;
            }
            return new Verdict(TransferCheck.REFERENCE_USED, "This receipt already paid for something else.");
        }
    }

    /** Banks that need account digits accept either party's, but do not say which: try both. */
    private Receipt lookUp(TransferBank bank, PaymentProofView proof, TransferAccount account) {
        List<String> details = new ArrayList<>();
        if (bank.accountDigits() > 0) {
            Set<String> endings = new LinkedHashSet<>();
            ending(proof.payerDetail(), bank.accountDigits()).ifPresent(endings::add);
            ending(account.accountNumber(), bank.accountDigits()).ifPresent(endings::add);
            details.addAll(endings);
        } else if (bank.needsPhone()) {
            phone(proof.payerDetail()).ifPresent(details::add);
        } else {
            details.add(null);
        }
        for (String detail : details) {
            Optional<Receipt> receipt = veritas.receipt(bank, proof.proofReference(), detail);
            if (receipt.isPresent()) {
                return receipt.get();
            }
        }
        return null;
    }

    private Instant startedAt(PaymentProofView proof) {
        return purchases.paymentCreatedAt(proof.paymentId()).orElse(proof.createdAt());
    }

    private Optional<TransferAccount> account(UUID countryId, TransferBank bank) {
        return accounts(countryId).stream().filter(a -> bank.name().equals(a.bank())).findFirst();
    }

    List<TransferAccount> accounts(UUID countryId) {
        String iso2 = countryId == null ? null
                : taxonomy.findCountryById(countryId).map(TaxonomyApi.CountryView::iso2).orElse(null);
        if (iso2 == null) {
            return List.of();
        }
        try {
            Map<String, Object> config = mapper.readValue(
                    payments.providerConfig(ManualPaymentProvider.PROVIDER_KEY).orElse("{}"),
                    new TypeReference<Map<String, Object>>() { });
            return ManualPaymentProvider.accounts(config, iso2);
        } catch (JacksonException e) {
            return List.of();
        }
    }

    /** Names a transfer the same way however its reference was entered, so it can only pay once. */
    static String settledReference(TransferBank bank, String reference) {
        return bank + ":" + bank.receiptReference(reference);
    }

    /** Members paste what their app shows them: spaces, or the receipt's link. */
    static String reference(String bank, String typed) {
        if (typed == null) return null;
        String reference = typed.replaceAll("\\s+", "");
        if (reference.isEmpty()) return null;
        if (TransferBank.of(bank).filter(b -> b != TransferBank.CBE).isPresent() && reference.contains("/")) {
            reference = reference.replaceAll("[/?#]+$", "").replaceAll("^.*/", "");
        }
        return reference;
    }

    private static Optional<String> ending(String number, int digits) {
        String all = number == null ? "" : number.replaceAll("\\D", "");
        return all.length() < digits ? Optional.empty() : Optional.of(all.substring(all.length() - digits));
    }

    private static Optional<String> phone(String number) {
        return ending(number, 9).map(n -> "251" + n);
    }
}
