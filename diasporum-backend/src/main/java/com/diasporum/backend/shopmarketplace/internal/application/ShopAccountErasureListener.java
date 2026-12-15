package com.diasporum.backend.shopmarketplace.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountDeletionRequestedEvent;
import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Joins the account-deletion flow: vetoes a deletion request while an individual seller still has
 * money or orders outstanding, and erases the shop's personal data when the account is erased.
 * Both run synchronously inside the identity transaction. See {@link AccountErasureService}.
 */
@Component
class ShopAccountErasureListener {

    private final AccountErasureService erasure;

    ShopAccountErasureListener(AccountErasureService erasure) {
        this.erasure = erasure;
    }

    @EventListener
    void onDeletionRequested(AccountDeletionRequestedEvent event) {
        erasure.requireDeletable(event.userId());
    }

    @EventListener
    void onAccountErased(AccountErasedEvent event) {
        erasure.erase(event.userId());
    }
}
