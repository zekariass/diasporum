package com.diasporum.backend.schema;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Keeps the fresh-install SQL and the Flyway migrations equivalent.
 *
 * <ol>
 *   <li>Flyway migrates an empty PostGIS 17 database (application startup).</li>
 *   <li>{@code pg_dump} (schema + migration-seeded data, without flyway_schema_history) is
 *       restored into a brand-new database in the same server.</li>
 *   <li>Both databases must have an identical schema dump and identical per-table row counts.</li>
 *   <li>The committed {@value #FRESH_INSTALL} must equal the dump, so the file can never drift
 *       from the migrations again. Regenerate it with
 *       {@code ./mvnw test -Dtest=FreshInstallSchemaEquivalenceTest -Ddiasporum.schema.export=true}.</li>
 * </ol>
 */
@SpringBootTest
@Testcontainers
class FreshInstallSchemaEquivalenceTest {

    static final String FRESH_INSTALL = "../Diasporum_v10.16/Diasporum_v10_16_strict_clean_install.sql";
    static final String SCHEMA_ONLY = "../Diasporum_v10.16/Diasporum_v10_16_full_schema.sql";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    private String exec(String... command) throws Exception {
        ExecResult result = postgres.execInContainer(command);
        if (result.getExitCode() != 0) {
            throw new IllegalStateException(String.join(" ", command) + " failed: " + result.getStderr());
        }
        return result.getStdout();
    }

    /** pg_dump 17.6+ emits per-run random {@code \restrict} keys; strip them and the version banner. */
    private static String normalize(String dump) {
        return dump.lines()
                .filter(l -> !l.startsWith("\\restrict") && !l.startsWith("\\unrestrict"))
                .filter(l -> !l.startsWith("-- Dumped from database version") && !l.startsWith("-- Dumped by pg_dump"))
                .collect(Collectors.joining("\n")) + "\n";
    }

    private static final java.util.regex.Pattern VARCHAR_ARRAY =
            java.util.regex.Pattern.compile("\\(\\(ARRAY\\[([^\\]]*)\\]\\)::text\\[\\]\\)");

    /**
     * PostgreSQL does not deparse every CHECK expression to a textual fixed point: an
     * {@code IN (...)} on a varchar column dumps as {@code ANY ((ARRAY['a'::character varying])::text[])}
     * and re-parses to {@code ANY (ARRAY[('a'::character varying)::text])}; nested ANDs lose their
     * parentheses. Both are the same constraint (likewise partial-index predicates). CHECK and
     * partial-index lines are therefore compared after
     * canonicalising the array cast and dropping parentheses (the token sequence must still be
     * identical); every other line is compared verbatim.
     */
    static String deparseNeutral(String schema) {
        return schema.lines().map(line -> {
            boolean expression = line.contains("CHECK (")
                    || (line.startsWith("CREATE") && line.contains(" INDEX ") && line.contains(" WHERE "));
            if (!expression) {
                return line;
            }
            java.util.regex.Matcher m = VARCHAR_ARRAY.matcher(line);
            StringBuilder sb = new StringBuilder();
            while (m.find()) {
                String items = m.group(1).replaceAll("('(?:[^']|'')*'::character varying)", "($1)::text");
                m.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement("(ARRAY[" + items + "])"));
            }
            m.appendTail(sb);
            return sb.toString().replace("(", "").replace(")", "");
        }).collect(Collectors.joining("\n"));
    }

    private String dump(String database, boolean schemaOnly) throws Exception {
        return normalize(exec("pg_dump", "-U", postgres.getUsername(), "-d", database, "--no-owner", "--no-privileges",
                "--exclude-table=flyway_schema_history", schemaOnly ? "--schema-only" : "--inserts",
                "--rows-per-insert=200"));
    }

    private Map<String, Long> rowCounts(String database) throws Exception {
        String out = exec("psql", "-U", postgres.getUsername(), "-d", database, "-At", "-c",
                "SELECT string_agg(format('%s|%s', table_name, (xpath('/row/c/text()', "
                        + "query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]),"
                        + " E'\\n' ORDER BY table_name) FROM information_schema.tables WHERE table_schema='public' "
                        + "AND table_type='BASE TABLE' AND table_name<>'flyway_schema_history'");
        Map<String, Long> counts = new LinkedHashMap<>();
        out.lines().filter(l -> l.contains("|")).forEach(l -> {
            String[] kv = l.split("\\|");
            counts.put(kv[0], Long.parseLong(kv[1].trim()));
        });
        return counts;
    }

    @Test
    void freshInstallDumpRestoresToTheMigratedSchemaAndMatchesTheCommittedFile() throws Exception {
        String db = postgres.getDatabaseName();
        String fullDump = dump(db, false);
        String schemaDump = dump(db, true);

        exec("createdb", "-U", postgres.getUsername(), "-T", "template0", "fresh_install_check");
        Path tmp = Files.createTempFile("fresh-install", ".sql");
        Files.writeString(tmp, fullDump, StandardCharsets.UTF_8);
        postgres.copyFileToContainer(org.testcontainers.utility.MountableFile.forHostPath(tmp), "/tmp/fresh.sql");
        exec("psql", "-U", postgres.getUsername(), "-d", "fresh_install_check", "-v", "ON_ERROR_STOP=1",
                "--single-transaction", "-q", "-f", "/tmp/fresh.sql");

        String restoredSchema = dump("fresh_install_check", true);
        boolean equivalent = deparseNeutral(schemaDump).equals(deparseNeutral(restoredSchema));
        if (!equivalent) {
            Files.writeString(Path.of("target/schema-migrated.sql"), schemaDump, StandardCharsets.UTF_8);
            Files.writeString(Path.of("target/schema-restored.sql"), restoredSchema, StandardCharsets.UTF_8);
        }
        assertTrue(equivalent,
                "restored schema differs from the migrated schema — diff target/schema-migrated.sql target/schema-restored.sql");
        assertEquals(rowCounts(db), rowCounts("fresh_install_check"), "restored seed data differs from migrations");

        String header = "-- Diasporum v10.16 strict clean install — GENERATED from Flyway V1..latest by\n"
                + "-- FreshInstallSchemaEquivalenceTest (pg_dump, PostGIS 17-3.5). Do not edit by hand.\n"
                + "-- Apply to an EMPTY database: psql -v ON_ERROR_STOP=1 --single-transaction -f <this file>\n"
                + "-- Equivalent to running the Flyway migrations, minus flyway_schema_history; to let Flyway manage\n"
                + "-- a database installed from this file, baseline it at the latest version.\n";
        String schemaHeader = "-- Diasporum v10.16 full schema (DDL only) — GENERATED, see the strict clean install header.\n";
        Path freshFile = Path.of(FRESH_INSTALL);
        Path schemaFile = Path.of(SCHEMA_ONLY);
        if (Boolean.getBoolean("diasporum.schema.export")) {
            Files.createDirectories(freshFile.getParent());
            Files.writeString(freshFile, header + fullDump, StandardCharsets.UTF_8);
            Files.writeString(schemaFile, schemaHeader + schemaDump, StandardCharsets.UTF_8);
        }
        assertTrue(Files.exists(freshFile), "missing " + FRESH_INSTALL + " — run with -Ddiasporum.schema.export=true");
        // DDL is deterministic: the committed schema file must match byte-for-byte.
        assertEquals(schemaHeader + schemaDump, Files.readString(schemaFile, StandardCharsets.UTF_8),
                SCHEMA_ONLY + " is out of date with the Flyway migrations — regenerate it");
        // Seed rows carry gen_random_uuid()/now() values, so the committed install file is checked by
        // installing it: same (deparse-neutral) schema and the same row count in every table.
        exec("createdb", "-U", postgres.getUsername(), "-T", "template0", "committed_install_check");
        postgres.copyFileToContainer(org.testcontainers.utility.MountableFile.forHostPath(freshFile), "/tmp/committed.sql");
        exec("psql", "-U", postgres.getUsername(), "-d", "committed_install_check", "-v", "ON_ERROR_STOP=1",
                "--single-transaction", "-q", "-f", "/tmp/committed.sql");
        assertTrue(deparseNeutral(schemaDump).equals(deparseNeutral(dump("committed_install_check", true))),
                FRESH_INSTALL + " installs a different schema than the Flyway migrations — regenerate it");
        assertEquals(rowCounts(db), rowCounts("committed_install_check"),
                FRESH_INSTALL + " seeds different data than the Flyway migrations — regenerate it");
    }
}
