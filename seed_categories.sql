-- ============================================================================
-- Diasporum — Country & business category seed (local development)
-- ----------------------------------------------------------------------------
-- country_categories and business_categories are admin-managed at runtime
-- (TaxonomyAdminService / BusinessDirectoryAdminService) and intentionally not
-- populated by Flyway migrations. This seed gives every country the standard
-- practical-life category set — mapped to FEED / EVENT / COMMUNITY_HELP via
-- country_category_modules — plus a global business-directory category list
-- (country_id NULL = visible in every country), so category pickers work in
-- local development.
--
-- Idempotent: safe to re-run (ON CONFLICT DO NOTHING throughout).
--
-- Run (from workspace root):
--   docker exec -i diasporum-postgres psql -U diasporum -d diasporum_dev_v10_12 \
--       -f - < seed_categories.sql
-- ============================================================================

-- --------------------------------------------------------------------------
-- 1. Country practical categories — the same set for every destination
--    country. modules[] drives country_category_modules (category_module
--    enum: FEED, EVENT, COMMUNITY_HELP).
-- --------------------------------------------------------------------------
CREATE TEMPORARY TABLE _seed_country_cats(
    slug text, name text, description text, color_token text, icon_key text,
    sort_order int, modules text[]
);

INSERT INTO _seed_country_cats VALUES
('general','General','Catch-all community discussion and announcements','slate','chatbubbles',1,'{FEED,EVENT,COMMUNITY_HELP}'),
('housing','Housing & Accommodation','Renting, flat shares, landlords and neighbourhoods','blue','home',2,'{FEED,COMMUNITY_HELP}'),
('immigration-legal','Immigration & Legal','Visas, permits, citizenship and official paperwork','violet','document-text',3,'{FEED,COMMUNITY_HELP}'),
('work-career','Work & Career','Job hunting, qualifications and workplace life','indigo','briefcase',4,'{FEED,COMMUNITY_HELP}'),
('money-banking','Money & Banking','Bank accounts, taxes, remittances and budgeting','green','cash',5,'{FEED,COMMUNITY_HELP}'),
('health-wellbeing','Health & Wellbeing','Doctors, health insurance, mental health and fitness','teal','medkit',6,'{FEED,COMMUNITY_HELP}'),
('education-family','Education & Family','Schools, childcare and family life abroad','amber','school',7,'{FEED,COMMUNITY_HELP}'),
('transport-driving','Transport & Driving','Driving licences, cars and public transport','cyan','car',8,'{FEED,COMMUNITY_HELP}'),
('food-culture','Food & Culture','Home cooking, restaurants and cultural life','orange','restaurant',9,'{FEED,EVENT}'),
('events-meetups','Events & Meetups','Community gatherings, meetups and celebrations','pink','calendar',10,'{FEED,EVENT}'),
('language-integration','Language & Integration','Language learning and settling into a new country','lime','language',11,'{FEED,COMMUNITY_HELP}'),
('faith-community','Faith & Community','Places of worship and faith community life','purple','people',12,'{FEED,EVENT}'),
('recommendations','Recommendations','Ask for and share local recommendations','rose','star',13,'{FEED,COMMUNITY_HELP}');

INSERT INTO country_categories(country_id,name,slug,description,color_token,icon_key,sort_order)
SELECT c.id, v.name, v.slug, v.description, v.color_token, v.icon_key, v.sort_order
FROM _seed_country_cats v CROSS JOIN countries c
ON CONFLICT(country_id,slug) DO NOTHING;

-- Module mappings join back by slug so re-runs also repair missing mappings
-- on pre-existing rows.
INSERT INTO country_category_modules(category_id,module_key)
SELECT cc.id, m::category_module
FROM country_categories cc
JOIN _seed_country_cats v ON v.slug=cc.slug
CROSS JOIN LATERAL unnest(v.modules) AS m
ON CONFLICT DO NOTHING;

DROP TABLE _seed_country_cats;

-- --------------------------------------------------------------------------
-- 2. Global business-directory categories (country_id NULL → visible in
--    every country; see BusinessDirectoryService.categories).
-- --------------------------------------------------------------------------
INSERT INTO business_categories(country_id,name,slug,icon_key) VALUES
(NULL,'Restaurant','restaurant','restaurant'),
(NULL,'Café & Bakery','cafe-bakery','cafe'),
(NULL,'Grocery & Food Market','grocery-market','basket'),
(NULL,'Hair Salon & Barber','hair-beauty','cut'),
(NULL,'Accounting & Tax','accounting-tax','calculator'),
(NULL,'Legal & Immigration Services','legal-immigration','scale'),
(NULL,'Real Estate & Property','real-estate','home'),
(NULL,'Medical & Dental','medical-dental','medkit'),
(NULL,'Pharmacy','pharmacy','bandage'),
(NULL,'Auto Repair & Sales','auto-services','car'),
(NULL,'Construction & Trades','construction-trades','hammer'),
(NULL,'IT & Digital Services','it-digital','desktop'),
(NULL,'Education & Tutoring','education-tutoring','school'),
(NULL,'Travel Agency','travel-agency','airplane'),
(NULL,'Money Transfer & Remittance','money-transfer','send'),
(NULL,'Events & Catering','events-catering','balloon'),
(NULL,'Cleaning Services','cleaning-services','sparkles'),
(NULL,'Childcare & Early Years','childcare','happy'),
(NULL,'Care & Support Services','care-services','heart'),
(NULL,'Retail & Fashion','retail-fashion','bag'),
(NULL,'Community & Religious Organisation','community-religious','people'),
(NULL,'Translation & Interpreting','translation','language'),
(NULL,'Insurance & Financial Services','insurance-financial','shield-checkmark'),
(NULL,'Shipping & Logistics','shipping-logistics','cube'),
(NULL,'Other Services','other-services','ellipsis-horizontal')
ON CONFLICT(slug) WHERE country_id IS NULL DO NOTHING;

SELECT count(*) AS country_categories FROM country_categories;
SELECT count(*) AS country_category_modules FROM country_category_modules;
SELECT count(*) AS business_categories FROM business_categories;
