-- ============================================================================
-- Diasporum — Country & business category seed (local development)
-- ----------------------------------------------------------------------------
-- country_categories and business_categories are admin-managed at runtime
-- (TaxonomyAdminService / BusinessDirectoryAdminService) and intentionally not
-- populated by Flyway migrations. This seed gives every country the canonical
-- contribution-purpose category set introduced in V62, mapped to FEED via
-- country_category_modules, plus a global business-directory category list
-- (country_id NULL = visible in every country), so category pickers work in
-- local development.
--
-- The old subject-based categories (housing, work-career, etc.) are no longer
-- seeded here. V62 deactivates any such rows already in the database.
--
-- Idempotent: safe to re-run (ON CONFLICT DO NOTHING throughout).
--
-- Run (from workspace root):
--   docker exec -i diasporum-postgres psql -U diasporum -d diasporum_dev_v10_12 \
--       -f - < seed_categories.sql
-- ============================================================================

-- --------------------------------------------------------------------------
-- 1. Canonical contribution-purpose categories (v10.17+).
--    One row per active country. category_code is the stable identifier.
--    modules[] drives country_category_modules (only FEED for all canonical).
-- --------------------------------------------------------------------------
CREATE TEMPORARY TABLE _seed_country_cats(
    category_code text, slug text, name text, description text,
    color_token text, icon_key text, sort_order int
);

INSERT INTO _seed_country_cats VALUES
('GENERAL',   'general',   'General',   'Community discussions and information',               'slate',   'chatbubbles-outline', 1),
('QUESTIONS', 'questions', 'Questions', 'Asking questions and requesting information',          'blue',    'help-circle-outline', 2),
('HELP',      'help',      'Help',      'Requesting assistance or support from the community',  'teal',    'hand-left-outline',   3),
('POLL',      'poll',      'Poll',      'Community polls and votes',                            'amber',   'stats-chart-outline', 4),
('JOB',       'job',       'Jobs',      'Employment opportunities and job-related information', 'indigo',  'briefcase-outline',   5),
('PROPERTY',  'property',  'Property',  'Accommodation and property information',               'violet',  'home-outline',        6),
('VEHICLE',   'vehicle',   'Vehicles',  'Vehicle information and opportunities',                'cyan',    'car-outline',         7),
('SPARE_BAG', 'spare-bag', 'Spare Bag', 'Travel logistics and baggage assistance',              'orange',  'bag-handle-outline',  8),
('SERVICE',   'service',   'Services',  'Offering, requesting or recommending services',        'green',   'construct-outline',   9);

-- Insert one row per active country for each canonical category.
INSERT INTO country_categories(country_id,name,slug,description,color_token,icon_key,sort_order,is_active,category_code)
SELECT c.id, v.name, v.slug, v.description, v.color_token, v.icon_key, v.sort_order, true, v.category_code
FROM _seed_country_cats v CROSS JOIN countries c
WHERE c.is_active = true
ON CONFLICT(country_id,slug) DO NOTHING;

-- Set category_code on any pre-existing row with the same slug (e.g. 'general'
-- seeded before V62). Re-runs are safe — DO NOTHING on the INSERT means this
-- UPDATE only fires for pre-existing rows that still lack a category_code.
UPDATE country_categories cc
SET    category_code = v.category_code,
       is_active     = true,
       color_token   = v.color_token,
       icon_key      = v.icon_key,
       sort_order    = v.sort_order
FROM   _seed_country_cats v
JOIN   countries c ON c.is_active = true
WHERE  cc.country_id = c.id
AND    cc.slug       = v.slug
AND    cc.category_code IS DISTINCT FROM v.category_code;

-- FEED module mappings for all canonical rows.
INSERT INTO country_category_modules(category_id,module_key)
SELECT cc.id, 'FEED'::category_module
FROM country_categories cc
WHERE cc.category_code IN
      ('GENERAL','QUESTIONS','HELP','JOB','PROPERTY','VEHICLE','SPARE_BAG','SERVICE','POLL')
ON CONFLICT DO NOTHING;

-- Deactivate any legacy subject-based rows still present (safe on fresh DBs
-- where none exist — zero rows updated is fine).
UPDATE country_categories
SET    is_active = false
WHERE  slug IN ('housing','immigration-legal','work-career','money-banking',
                'health-wellbeing','education-family','transport-driving',
                'food-culture','events-meetups','language-integration',
                'faith-community','recommendations')
AND    category_code IS NULL;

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
