package com.diasporum.backend.notifications.internal.application;

import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * The signed-in user's Expo push tokens. A token identifies one app install,
 * so it belongs to whoever registered it last: registering a token another
 * account holds moves it (the previous owner signed out on that device), and
 * queued pushes for the previous owner are cancelled so they never reach the
 * new one. The token also follows the session that registered it: a revoked or
 * expired session receives no pushes ({@link PushDispatcher#DELIVERABLE}).
 * Registration works whether or not push delivery is enabled.
 */
@Service
public class DeviceTokenService {

    /** Expo push token as issued by {@code expo-notifications}. */
    public static final Pattern EXPO_TOKEN =
            Pattern.compile("^Expo(nent)?PushToken\\[[A-Za-z0-9_\\-]{10,200}]$");
    public static final Set<String> PLATFORMS = Set.of("IOS", "ANDROID");
    /** Active tokens per user; the least recently used beyond this are deactivated. */
    static final int MAX_ACTIVE_PER_USER = 10;

    private static final String UPSERT = "INSERT INTO device_tokens(user_id,provider,token,"
            + "platform,device_id,app_version,session_id,is_active,last_used_at)"
            + " VALUES(?,'EXPO',?,?,?,?,"
            + "(SELECT s.id FROM user_sessions s WHERE s.id=? AND s.user_id=?),true,now())"
            + " ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,provider='EXPO',"
            + "platform=EXCLUDED.platform,device_id=EXCLUDED.device_id,"
            + "app_version=EXCLUDED.app_version,session_id=EXCLUDED.session_id,is_active=true,invalidated_at=NULL,"
            + "invalidation_reason=NULL,last_used_at=now(),updated_at=now()"
            + " RETURNING id";

    /** Another token this user registered from the same install (token rotated). */
    private static final String REPLACE_SAME_DEVICE = "UPDATE device_tokens SET is_active=false,"
            + "invalidated_at=now(),invalidation_reason='REPLACED',updated_at=now()"
            + " WHERE user_id=? AND device_id=? AND id<>? AND is_active";

    private static final String CAP_ACTIVE = "UPDATE device_tokens SET is_active=false,"
            + "invalidated_at=now(),invalidation_reason='TOKEN_LIMIT',updated_at=now()"
            + " WHERE id IN (SELECT id FROM device_tokens WHERE user_id=? AND is_active"
            + " ORDER BY COALESCE(last_used_at,updated_at) DESC, id DESC OFFSET ?)";

    /** Queued pushes on this token that were meant for someone else. */
    private static final String CANCEL_FOREIGN = "UPDATE notification_deliveries d"
            + " SET status='CANCELLED',last_error_code='TOKEN_REASSIGNED',updated_at=now()"
            + " FROM notifications n WHERE d.notification_id=n.id AND d.device_token_id=?"
            + " AND d.status IN ('PENDING','FAILED','SENDING') AND n.recipient_user_id<>?";

    private static final String SIGN_OUT = "UPDATE device_tokens SET is_active=false,"
            + "invalidated_at=now(),invalidation_reason='SIGNED_OUT',updated_at=now()"
            + " WHERE token=? AND user_id=? AND is_active";

    private static final String SIGN_OUT_ALL = "UPDATE device_tokens SET is_active=false,"
            + "invalidated_at=now(),invalidation_reason='SIGNED_OUT_ALL',updated_at=now()"
            + " WHERE user_id=? AND is_active";

    private final JdbcTemplate jdbc;

    public DeviceTokenService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public void register(UUID userId, UUID sessionId, String token, String platform, String deviceId,
            String appVersion) {
        String t = requireToken(token);
        String p = platform == null ? null : platform.trim().toUpperCase(java.util.Locale.ROOT);
        if (p == null || !PLATFORMS.contains(p)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_PLATFORM");
        }
        String device = clean(deviceId, 200);
        UUID id = jdbc.queryForObject(UPSERT, UUID.class, userId, t, p, device,
                clean(appVersion, 50), sessionId, userId);
        jdbc.update(CANCEL_FOREIGN, id, userId);
        if (device != null) {
            jdbc.update(REPLACE_SAME_DEVICE, userId, device, id);
        }
        jdbc.update(CAP_ACTIVE, userId, MAX_ACTIVE_PER_USER);
    }

    /**
     * Idempotent sign-out of one install. A token the caller does not own, or
     * one that was never registered (including a malformed one), is a no-op.
     */
    @Transactional
    public void unregister(UUID userId, String token) {
        if (token != null && !token.isBlank()) {
            jdbc.update(SIGN_OUT, token.trim(), userId);
        }
    }

    /** Sign-out everywhere: every active token of the user stops receiving pushes. */
    @Transactional
    public int deactivateAll(UUID userId) {
        return jdbc.update(SIGN_OUT_ALL, userId);
    }

    private static String requireToken(String token) {
        String t = token == null ? "" : token.trim();
        if (!EXPO_TOKEN.matcher(t).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_PUSH_TOKEN");
        }
        return t;
    }

    private static String clean(String value, int max) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String v = value.trim();
        return v.length() <= max ? v : v.substring(0, max);
    }
}
