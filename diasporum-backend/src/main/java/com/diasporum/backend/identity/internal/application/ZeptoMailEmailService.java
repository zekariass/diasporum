package com.diasporum.backend.identity.internal.application;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/**
 * Transactional email through Zoho ZeptoMail's HTTP send API (owner decision Q5).
 * Activated by {@code diasporum.mail.provider=zeptomail}; startup fails without a send
 * token. {@code POST {api-url}} with {@code Authorization: Zoho-enczapikey <token>} and a
 * JSON body of from / to / subject / htmlbody / textbody (optional bounce_address).
 *
 * <p>Delivery failures are logged, not thrown: the account action that triggered the email
 * has already been recorded and the user can ask for the email again (resend
 * verification, request another reset). Tokens appear only in the email body, never in logs.
 */
@Service
@ConditionalOnProperty(name = "diasporum.mail.provider", havingValue = "zeptomail")
class ZeptoMailEmailService implements EmailService {

    private static final Logger log = LoggerFactory.getLogger(ZeptoMailEmailService.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final HttpClient http;
    private final URI apiUrl;
    private final String token;
    private final String from;
    private final String fromName;
    private final String bounceAddress;
    private final String appBaseUrl;

    ZeptoMailEmailService(
            @Value("${diasporum.mail.zeptomail.api-url}") String apiUrl,
            @Value("${diasporum.mail.zeptomail.token:}") String token,
            @Value("${diasporum.mail.from:no-reply@diasporum.local}") String from,
            @Value("${diasporum.mail.from-name:Diasporum}") String fromName,
            @Value("${diasporum.mail.zeptomail.bounce-address:}") String bounceAddress,
            @Value("${diasporum.mail.app-base-url}") String appBaseUrl) {
        if (token == null || token.isBlank()) {
            throw new IllegalStateException("diasporum.mail.provider=zeptomail requires"
                    + " DIASPORUM_ZEPTOMAIL_TOKEN (the agent's Send Mail token).");
        }
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
        this.apiUrl = URI.create(apiUrl);
        this.token = token.trim().startsWith("Zoho-enczapikey ") ? token.trim().substring(16) : token.trim();
        this.from = from;
        this.fromName = fromName;
        this.bounceAddress = bounceAddress == null || bounceAddress.isBlank() ? null : bounceAddress.trim();
        this.appBaseUrl = appBaseUrl.endsWith("/") ? appBaseUrl.substring(0, appBaseUrl.length() - 1) : appBaseUrl;
    }

    @Override
    public void sendVerification(String to, String token) {
        String link = appBaseUrl + "/verify-email?token=" + token;
        send(to, "Verify your Diasporum email",
                "Welcome to Diasporum. Confirm this email address to activate your account:",
                link, "Verify email",
                "This link expires in 24 hours. If you did not create an account, ignore this message.");
    }

    @Override
    public void sendPasswordReset(String to, String token) {
        String link = appBaseUrl + "/reset-password?token=" + token;
        send(to, "Reset your Diasporum password",
                "A password reset was requested for your Diasporum account.",
                link, "Set a new password",
                "This link expires in 1 hour. If you did not request a reset, ignore this message.");
    }

    @Override
    public void sendSecurityNotification(String to, String subject, String body) {
        send(to, subject, body, null, null, null);
    }

    /** Builds the ZeptoMail request body; package-visible for tests. */
    Map<String, Object> body(String to, String subject, String intro, String link, String linkLabel,
            String footer) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("from", Map.of("address", from, "name", fromName));
        body.put("to", List.of(Map.of("email_address", Map.of("address", to))));
        body.put("subject", subject);
        body.put("htmlbody", html(intro, link, linkLabel, footer));
        body.put("textbody", text(intro, link, footer));
        if (bounceAddress != null) {
            body.put("bounce_address", bounceAddress);
        }
        return body;
    }

    private void send(String to, String subject, String intro, String link, String linkLabel, String footer) {
        try {
            String json = JSON.writeValueAsString(body(to, subject, intro, link, linkLabel, footer));
            HttpRequest request = HttpRequest.newBuilder(apiUrl)
                    .timeout(Duration.ofSeconds(15))
                    .header("Authorization", "Zoho-enczapikey " + token)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() / 100 == 2) {
                log.info("Email '{}' accepted by ZeptoMail for {}", subject, to);
            } else {
                // The body carries ZeptoMail's error code, never our token or link.
                log.error("ZeptoMail rejected email '{}' for {}: HTTP {} {}", subject, to,
                        response.statusCode(), truncate(response.body()));
            }
        } catch (Exception e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.error("ZeptoMail delivery failed for '{}' to {}: {}", subject, to, e.toString());
        }
    }

    private static String html(String intro, String link, String linkLabel, String footer) {
        List<String> parts = new ArrayList<>();
        parts.add("<div style=\"font-family:Inter,Arial,sans-serif;font-size:15px;line-height:22px;color:#1C1B22\">");
        parts.add("<p>" + escape(intro) + "</p>");
        if (link != null) {
            parts.add("<p><a href=\"" + escape(link) + "\" style=\"display:inline-block;padding:12px 20px;"
                    + "background:#7C3AED;color:#FFFFFF;border-radius:999px;text-decoration:none;font-weight:600\">"
                    + escape(linkLabel) + "</a></p>");
            parts.add("<p style=\"font-size:13px;color:#6B6873\">Or open this link: " + escape(link) + "</p>");
        }
        if (footer != null) {
            parts.add("<p style=\"font-size:13px;color:#6B6873\">" + escape(footer) + "</p>");
        }
        parts.add("</div>");
        return String.join("", parts);
    }

    private static String text(String intro, String link, String footer) {
        return intro + (link == null ? "" : "\n\n" + link) + (footer == null ? "" : "\n\n" + footer);
    }

    private static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private static String truncate(String s) {
        return s == null ? "" : s.length() > 300 ? s.substring(0, 300) : s;
    }
}
