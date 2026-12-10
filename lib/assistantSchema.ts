// Compact schema digest for the data assistant's run_sql tool: the
// tenant-visible tables and views only. Hand-curated from the migrations:
// enough for the model to write sensible SELECTs; a wrong guess comes back
// as a SQL error it can correct. Isolation note: every query runs as the
// user through RLS (assistant_query is SECURITY INVOKER); this text is
// documentation, not a security boundary.

export const ASSISTANT_SCHEMA_SUMMARY = `
This organization's PostgreSQL tables and views (query with run_sql; you only ever see this organization's rows).
Acres columns are computed from geometry in PostGIS. Prefer the *_geo views for land; they carry acres and GeoJSON.

LAND
- properties_geo(id, name, county, state, notes, acres, fsa_numbers text[], entity_id, boundary_geojson)
- parcels_geo(id, property_id, parcel_number, county, notes, acres, deeded_acres, source, name, boundary_geojson)   -- name: the owner's name for the parcel, e.g. 'River North - Field' (nullable)
- fields_geo(id, property_id, name, notes, acres, irrigated_acres, boundary_geojson)   -- "Ag Fields" in the app; dryland = acres - irrigated_acres
- pastures_geo(id, property_id, name, notes, acres)   -- shown to users as "Pasture/Grassland"
- wetlands_geo(id, property_id, name, notes, acres)   -- open wetlands only; forested bottomland is a timber stand
- pollinator_habitats_geo(id, property_id, name, notes, program, year_established, seed_mix, acres)   -- wildflower/native-grass plantings for pollinators (CRP CP-42, EQIP)
- timber_stands_geo(id, property_id, name, stand_type 'planted_pine'|'natural_pine'|'hardwood'|'mixed'|'other', species, year_established, site_index, last_thinning_year, last_burn_year, notes, acres, tpa_planted, site_index_base_age 25|50, management_goal 'timber'|'wildlife'|'mixed'|'aesthetics'|'conservation')   -- last_thinning_year/last_burn_year are legacy; prefer stand_activities
- cemeteries_geo(id, property_id, name, notes, acres (polygons only), geom_geojson)   -- a plot or a single marker
- maintenance_issues_geo(id, property_id nullable, field_id nullable, issue_type 'wash'|'sinkhole'|'broken_terrace'|'road_washout'|'other', label, notes, severity 'low'|'medium'|'high' nullable, status 'open'|'resolved', resolved_at, acres, geom_geojson, created_at)   -- problems needing attention, NOT land
- roads_geo(id, property_id, name, road_type 'gravel'|'dirt'|'paved'|'field_road'|'other', notes, length_feet, miles)
- easements_geo(id, property_id nullable, name, easement_type (powerline, pipeline, waterline_sewer, telecom_fiber, access_row, public_road_row, railroad, drainage, flowage, conservation, cemetery_access, construction_temp, solar_wind, other), relationship 'burdens_this_property'|'benefits_this_property', holder, recorded_ref, expiration_date, width_ft, elevation_ft, program, restrictions, emergency_phone, notes, acres (polygons), length_feet, miles (lines))
- assets_geo(id, property_id nullable, asset_type (well, irrigation_pivot, underground_pipe, riser, shop, shed, barn, grain_bin, grain_bin_site, house, fence, pond_dam, other), name, year_installed, condition, estimated_value, notes, details jsonb (grain_bin capacity_bu = bushels), parent_asset_id (a bin's grain_bin_site, a pivot's well), is_active, geom_geojson)
- entities(id, name, entity_type 'individual'|'llc'|'corporation'|'partnership'|'trust'|'estate'|'other', notes)   -- ownership level above properties (properties.entity_id)
- entity_aliases(id, entity_id, alias, normalized_alias, source_county, source_state)

TENANTS, LEASES, INCOME
- tenants(id, name, contact_person, phone, email, mailing_address, insurance_on_file bool, insurance_expires date, notes)
- leases(id, tenant_id, lease_type 'agricultural'|'hunting', name, status 'draft'|'active'|'expired'|'terminated', start_date, end_date, auto_renew, termination_notice_days, rent_structure 'cash'|'flex'|'crop_share'|null, terms jsonb, payment_schedule jsonb, special_provisions)
  terms jsonb keys: cash rate_per_acre / lump_sum; flex base_rate_per_acre, bonus_description; crop_share landowner_share_pct, shares_expenses, expense_share_pct; price_method; gov_payment_share_pct
- lease_lands(id, lease_id, property_id, field_id nullable, leased_acres)   -- total leased acres rolls up from here
- lease_year_assumptions(id, lease_id, year, data jsonb)   -- per-year projections (crops array with acres, expected_yield, expected_price)
- expected_payments(id, lease_id nullable, timber_sale_id nullable, year, label, due_date, expected_amount)
- payments(id, lease_id nullable, timber_sale_id nullable, expected_payment_id nullable, received_date, amount, method, check_number, memo)
  NOTE: payment status (upcoming, due soon, past due, paid, partial) is computed in the app, not stored; prefer income_summary for projections.
- income_records(id, year, received_date nullable, period, payer, entity_id nullable, property_id nullable, income_type 'farmland_cash_rent'|'share_rent'|'hunting'|'timber'|'solar'|'tower'|'commercial_rent'|'government'|'other', amount, basis 'received'|'accrued'|'calculated', needs_review bool, notes)   -- income received OUTSIDE a lease payment or a timber settlement: the rent, solar, tower, building (commercial_rent), and timber history from the old books, plus one-off receipts. The Income page counts these in their year, so a question about past rent, tower, solar, or building income must look here (sum amount by year and income_type). basis 'accrued' = owed, 'calculated' = worked out but not confirmed paid; needs_review = a person should check the row. A record may name a property, only an entity, or neither.

TIMBER SALES
- timber_sales(id, sale_name, buyer_name, buyer_tenant_id, sale_type 'lump_sum'|'pay_as_cut', status 'active'|'completed'|'expired', harvest_type, contract_date, harvest_deadline, performance_deposit, sale_acres, lump_sum_price, stumpage_rates jsonb, payment_schedule jsonb, delivered_net bool, allocation_method 'by_acres'|'manual'|'none', notes)
- timber_sale_stands(id, timber_sale_id, timber_stand_id, allocation_pct)
- timber_settlements(id, timber_sale_id, settlement_date, period_start, period_end, lines jsonb, total_amount, check_number, allocation jsonb)   -- pay-as-cut receipts; count directly as received timber income
- stand_activities(id, property_id, activity_type 'site_prep'|'planting'|'herbicide'|'precommercial_thin'|'thinning'|'harvest'|'prescribed_burn'|'fertilization'|'firebreak'|'road_work'|'boundary_marking'|'inspection'|'damage'|'cruise'|'other', status 'done'|'planned'|'skipped', activity_year, activity_date, title, notes, performed_by, acres_treated, timber_sale_id, plan_key, details jsonb)   -- dated stand history and scheduled work; skipped = a schedule suggestion answered "not needed"
- stand_activity_stands(activity_id, timber_stand_id, acres)   -- which stands an activity covered
- timber_costs(id, property_id, activity_id, timber_sale_id, paid_date, amount, vendor, description, tax_category 'reforestation'|'operating_expense'|'selling_expense'|'capital_improvement'|'not_sure', notes)   -- money spent on timber work; tax_category is a suggestion for the accountant
- timber_accounts(id, property_id, entity_id, name, acquisition_type 'purchase'|'inheritance'|'gift'|'transfer'|'unknown', acquired_date, total_value, land_value, timber_value, improvements_value, basis_source, acres_covered, notes)   -- timber basis per tract; timber_value is the OPENING timber basis
- timber_account_products(account_id, product, unit 'ton'|'mbf', opening_volume, opening_basis)   -- product 'all_timber' = one pool
- timber_account_entries(account_id, entry_date, entry_type 'depletion'|'capitalized_cost'|'volume_adjustment'|'casualty_loss'|'other', product, volume_change, basis_change, timber_sale_id, cost_id, memo)   -- basis left = sum(opening_basis) + sum(basis_change); depletion rows are negative
- cost_share_awards(id, property_id, entity_id, program 'eqip'|'csp'|'crp'|'afc_spb'|'longleaf'|'other', agency, contract_number, title, status 'applied'|'active'|'completed'|'cancelled', signed_date, end_date, approved_amount, acres, practices, obligations_until, notes)
- cost_share_payments(award_id, received_date, amount, practice, sec126_choice 'exclude'|'include'|'undecided')   -- excluded = Sec 126, nets out of the replanting deduction; timber_costs.cost_share_award_id links a cost to the award that helped pay it
- timber_sale_bids(timber_sale_id, bidder, amount, received_date, is_winner)   -- sealed bids; timber_sales also has stage ('planning'|'cruise'|'marketing'|'contract'|'harvesting'|'closeout'|'complete'), forester_name, forester_fee_pct, min_bid, bid_date, harvest_start, harvest_end, closeout_date, deposit_returned_date, reforestation_due, form_1099s_received, form_1099s_amount, checklist jsonb
- parcel_valuations(parcel_id, record_year, attributes jsonb, source, fetched_at)   -- yearly copy of each parcel's county GIS record (saved by trigger on every refresh); parcels also has current_use_status 'enrolled'|'not_enrolled'|'unknown' and is_homestead
- tax_current_use_values(state, tax_year, land_type 'crop_pasture'|'timber', rating 'good'|'average'|'poor'|'nonproductive', value_per_acre)   -- ADOR current use table (reference)
- tax_millage_rates(state, county, district, tax_year, total_mills, components jsonb, timber_per_acre, dwelling_fee, verified)   -- district millage (reference); district '*' = county rural default

PROPERTY TAXES
- tax_statements(id, tax_year, county, state, authority_name, account_number, account_kind, taxpayer_name_printed, care_of_printed, entity_id nullable, entity_evidence, source_document_id, amount_due (the statement total), line_total, reconciled bool, due_date, delinquent_date, notes, label (what the bill covers in the owner's words, e.g. 'Contents within business'; the same on every statement of one county account))   -- the HEADER: how the county billed; one statement can cover many parcels. A PERSONAL PROPERTY bill (business contents, equipment) is a statement whose lines are all line_type 'personal_property': it has no parcel, belongs to its entity, and is followed year to year by county + account_number
- tax_statement_lines(id, tax_statement_id, line_no, tax_year, line_type 'real_property'|'personal_property', identifiers jsonb [{label, kind, value, normalized}], appraised_value, assessed_value, tax_due, exemptions, legal_description, property_address, acres, parcel_id nullable (unmatched lines await a parcel), match_source, match_evidence, confirmed bool)   -- one line per parcel block on the statement; a parcel is covered for a year when a real_property line links to it
- tax_payments(id, tax_statement_id, paid_date, amount, method, memo, paid_by_owner_id nullable (the owner who paid the county personally; null = the entity paid), receipt_document_id nullable (documents row of the receipt; one receipt can cover many payments))   -- payments apply to the whole statement; allocate to parcels by line tax_due share
- owners(id, name, notes)   -- the PEOPLE who own a share of a tract and file their own return (not entities, which hold title)
- property_owners(id, property_id, owner_id, share_pct)   -- each owner's percent of a property; a property with no rows is simply its entity's. A personally paid tax payment is split by these shares
- tax_reimbursements(id, tax_payment_id, owner_id (the co-owner who paid their share back to the owner who paid the county), amount, paid_date, method, memo)   -- admins only
- parcel_identifiers(id, parcel_id, kind 'parcel_number'|'ppin'|'account_number'|'key_number'|'receipt_number'|..., label, value, normalized, source 'county_import'|'tax_statement'|'manual', first_seen_at, last_seen_at)   -- every number a county prints for a parcel
- entity_accounts(id, county, state, account_number, entity_id, taxpayer_name_printed, confirmed_at)   -- recurring statement accounts registered to entities
- county_tax_defaults(id, county, state, due_month, due_day, delinquent_month, delinquent_day)
  NOTE: tax status (paid, partial, unpaid, delinquent) is computed from payments vs amount_due; prefer taxes_status.

DOCUMENTS
- documents(id, entity_type ('property','parcel','field','pasture','wetland','pollinator_habitat','easement','timber_stand','stand_activity','timber_account','cost_share_award','road','asset','entity','tenant','lease','timber_sale','tax_statement'), entity_id, file_name, storage_path, content_type, size_bytes, doc_type (deed_warranty, deed_quitclaim, deed_timber, deed_mineral, title_insurance, title_opinion, closing_statement, probate_estate, survey_plat, legal_description, easement_deed, mortgage_dot, lien_release, fsa_156ez, fsa_map, crp_contract, nrcs_conservation_plan, wetland_determination, hel_determination, appraisal, timber_cruise, management_plan, soil_survey, insurance_policy, hunting_agreement, current_use_application, other), title, extracted jsonb, extracted_at, extraction_reviewed, created_at)

GOVERNMENT PAYMENTS (FSA)
- fsa_farms(id, farm_number, state, county, farmland_acres, cropland_acres, dcp_cropland_acres, notes)
- fsa_farm_properties(id, fsa_farm_id, property_id, allocation_pct)
- fsa_base_acres(id, fsa_farm_id, commodity (corn, soybeans, wheat, seed_cotton, grain_sorghum, oats, barley, peanuts, canola, sesame), base_acres, plc_yield, tract_numbers text[])
- fsa_elections(id, fsa_farm_id, commodity, program_year, election 'plc'|'arc_co'|'arc_ic')   -- default PLC when no row
  NOTE: projected ARC/PLC payments are computed by gov_payments_summary, never stored.

TENANT FARM DATA (shared by the farmer's own software; read-only here)
- farm_connections(id, label, status 'active'|'error'|'revoked', operation_name, landowner_name, field_count, last_synced_at, entities jsonb [{id, name, field_count}] the tenant's farming entities)
- field_mappings(id, farm_connection_id, remote_field_id, remote_name, remote_acres, remote_farm, remote_entity_id, remote_entity_name, local_field_id nullable, local_property_id nullable, status 'suggested'|'confirmed'|'ignored')
- farm_field_data(id, farm_connection_id, remote_field_id, crop_year, crop, planted_acres, irrigated_acres, dryland_acres, planting_date, varieties jsonb, harvested_acres, harvest_status 'complete'|'in_progress'|'unharvested' (null on pre-status rows; a yield is ACTUAL only when complete, production/harvested_acres; never compute a yield mid-harvest), production_units (null when yields are not shared), production_unit 'bu'|'lbs', yield_shared, remote_entity_id, remote_entity_name the tenant's farming entity operating the field)
- farm_marketing_prices(id, farm_connection_id, crop, crop_year, projected_avg_price, unit 'usd_per_bu'|'cents_per_lb', is_final, as_of, remote_entity_id null = the whole operation, remote_entity_name)
- farm_projected_yields(id, farm_connection_id, remote_field_id, crop, crop_year, planted_acres, yield_per_acre, unit 'bu_per_ac'|'lbs_per_ac', basis 'expected'|'actual', practices jsonb, remote_entity_id)
- tenants(id, name, contact_person, phone, email, farm_connection_id nullable, farm_entity_id nullable, farm_entity_name nullable)   -- a tenant may be one farming entity of one connection

Tips: join land to ownership via properties_geo.entity_id -> entities.id; route parcels to properties via parcels_geo.property_id; sum acres with round(sum(acres)::numeric, 1).
`;
