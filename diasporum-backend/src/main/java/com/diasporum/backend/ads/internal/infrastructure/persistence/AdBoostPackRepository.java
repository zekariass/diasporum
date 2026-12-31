package com.diasporum.backend.ads.internal.infrastructure.persistence;

import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackInput;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackView;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AdBoostPackRepository {

    private static final String SELECT = "SELECT id,views,days,store_product_id,is_active FROM ad_boost_packs";

    private final JdbcTemplate jdbc;

    public AdBoostPackRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<BoostPackView> all() {
        return jdbc.query(SELECT + " ORDER BY views", AdBoostPackRepository::row);
    }

    public Optional<BoostPackView> pack(UUID id) {
        return jdbc.query(SELECT + " WHERE id=?", AdBoostPackRepository::row, id).stream().findFirst();
    }

    public UUID insert(BoostPackInput input) {
        return jdbc.queryForObject("INSERT INTO ad_boost_packs(views,days,store_product_id,is_active)"
                + " VALUES(?,?,?,?) RETURNING id", UUID.class, input.views(), input.days(), input.storeProductId(),
                input.active());
    }

    public boolean update(UUID id, BoostPackInput input) {
        return jdbc.update("UPDATE ad_boost_packs SET views=?,days=?,store_product_id=?,is_active=?,updated_at=now()"
                + " WHERE id=?", input.views(), input.days(), input.storeProductId(), input.active(), id) > 0;
    }

    /** Whether a boost made with the pack still has to be paid. */
    public boolean awaited(UUID id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM ad_campaigns WHERE boost_pack_id=?"
                + " AND status IN ('PENDING_REVIEW','PENDING_PAYMENT'))", Boolean.class, id));
    }

    public boolean delete(UUID id) {
        return jdbc.update("DELETE FROM ad_boost_packs WHERE id=?", id) > 0;
    }

    private static BoostPackView row(ResultSet rs, int i) throws SQLException {
        return new BoostPackView(rs.getObject("id", UUID.class), rs.getInt("views"), rs.getInt("days"),
                rs.getString("store_product_id"), rs.getBoolean("is_active"));
    }
}
