import type { Geometry, MultiLineString, MultiPolygon } from "geojson";
import type { DocType } from "@/lib/documents";

// Row shapes as the app reads them (geometry comes from the *_geo views
// as parsed GeoJSON).

// Migration 0034 renamed the roles: owner -> admin, member -> user.
// Admins see everything in the org; users see only their granted
// entities (entity_access, enforced in RLS).
export type Role = "admin" | "user";

export interface Organization {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  organization_id: string | null;
  role: Role | null;
  full_name: string | null;
  email: string;
  is_platform_admin: boolean;
  created_at: string;
  updated_at: string;
}

export interface Invite {
  id: string;
  organization_id: string;
  email: string;
  role: Role;
  // Initial entity grants copied into entity_access when a user-role
  // invite is accepted (migration 0034).
  entity_ids: string[];
  invited_by: string | null;
  accepted_at: string | null;
  created_at: string;
}

export interface PropertyGeo {
  id: string;
  organization_id: string;
  name: string;
  county: string | null;
  state: string | null;
  notes: string | null;
  acres: number | null;
  boundary_geojson: MultiPolygon | null;
  created_at: string;
  updated_at: string;
  entity_id: string | null;
  fsa_numbers: string[] | null;
}

// The ownership level above properties: LLCs, corporations, trusts, and
// individuals. Unified with the county-records owner matching: aliases
// (entity_aliases) hang off these same rows.
export type LandEntityType =
  | "individual"
  | "llc"
  | "corporation"
  | "partnership"
  | "trust"
  | "estate"
  | "other";

export interface LandEntity {
  id: string;
  organization_id: string;
  name: string;
  entity_type: LandEntityType;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParcelGeo {
  id: string;
  organization_id: string;
  property_id: string;
  parcel_number: string;
  county: string | null;
  notes: string | null;
  acres: number | null;
  deeded_acres: number | null;
  source: string | null;
  name: string | null; // the owner's name for the parcel (migration 0056)
  boundary_geojson: MultiPolygon | null;
  created_at: string;
  updated_at: string;
}

export interface FieldGeo {
  id: string;
  organization_id: string;
  property_id: string;
  name: string;
  notes: string | null;
  acres: number | null;
  irrigated_acres: number | null; // derived in PostGIS from irrigation coverage
  boundary_geojson: MultiPolygon | null;
  created_at: string;
  updated_at: string;
}

export interface PastureGeo {
  id: string;
  organization_id: string;
  property_id: string;
  name: string;
  notes: string | null;
  acres: number | null;
  boundary_geojson: MultiPolygon | null;
  created_at: string;
  updated_at: string;
}

// Open wetlands (marsh, sloughs, duck holes, easement ground); forested
// bottomland stays a timber stand.
export interface WetlandGeo {
  id: string;
  organization_id: string;
  property_id: string;
  name: string;
  notes: string | null;
  acres: number | null;
  boundary_geojson: MultiPolygon | null;
  created_at: string;
  updated_at: string;
}

// Pollinator habitat (migration 0043): wildflower and native-grass
// plantings for bees and butterflies (CRP CP-42, EQIP, a monarch
// waystation, a field border). Polygon-only; photos attach like any
// other land type.
export interface PollinatorHabitatGeo {
  id: string;
  organization_id: string;
  property_id: string;
  name: string;
  notes: string | null;
  program: string | null;
  year_established: number | null;
  seed_mix: string | null;
  acres: number | null;
  boundary_geojson: MultiPolygon | null;
  created_at: string;
  updated_at: string;
}

export type AssetType =
  | "well"
  | "irrigation_pivot"
  | "underground_pipe"
  | "riser"
  | "shop"
  | "shed"
  | "barn"
  | "grain_bin"
  | "grain_bin_site"
  | "house"
  | "fence"
  | "pond_dam"
  | "other";

export type StandType =
  | "planted_pine"
  | "natural_pine"
  | "hardwood"
  | "mixed"
  | "other";

export type RoadType = "gravel" | "dirt" | "paved" | "field_road" | "other";

export type Condition = "excellent" | "good" | "fair" | "poor";

export interface TimberStandGeo {
  id: string;
  organization_id: string;
  property_id: string;
  name: string;
  stand_type: StandType | null;
  species: string | null;
  year_established: number | null;
  site_index: number | null;
  last_thinning_year: number | null;
  last_burn_year: number | null;
  notes: string | null;
  acres: number | null;
  boundary_geojson: MultiPolygon | null;
  created_at: string;
  updated_at: string;
  // migration 0045
  tpa_planted: number | null;
  site_index_base_age: number | null;
  management_goal: string | null;
}

// Migration 0045: a stand's dated history and its costs.
export interface StandActivityRow {
  id: string;
  organization_id: string;
  property_id: string;
  activity_type: string;
  status: "planned" | "done" | "skipped";
  activity_year: number;
  activity_date: string | null;
  title: string | null;
  notes: string | null;
  performed_by: string | null;
  acres_treated: number | null;
  timber_sale_id: string | null;
  plan_key: string | null;
  details: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface TimberCostRow {
  id: string;
  organization_id: string;
  property_id: string;
  activity_id: string | null;
  timber_sale_id: string | null;
  paid_date: string;
  amount: number;
  vendor: string | null;
  description: string | null;
  tax_category: string;
  notes: string | null;
  cost_share_award_id?: string | null; // migration 0047
}

// Migration 0047: cost-share contracts and payments received.
export interface CostShareAwardRow {
  id: string;
  organization_id: string;
  property_id: string;
  entity_id: string | null;
  program: string;
  agency: string | null;
  contract_number: string | null;
  title: string;
  status: string;
  signed_date: string | null;
  end_date: string | null;
  approved_amount: number | null;
  acres: number | null;
  practices: string | null;
  obligations_until: string | null;
  notes: string | null;
}

export interface CostSharePaymentRow {
  id: string;
  award_id: string;
  received_date: string;
  amount: number;
  practice: string | null;
  sec126_choice: string;
  notes: string | null;
}

// Migration 0046: timber basis accounts and their ledger.
export interface TimberAccountRow {
  id: string;
  organization_id: string;
  property_id: string;
  entity_id: string | null;
  name: string;
  acquisition_type: string;
  acquired_date: string | null;
  total_value: number | null;
  land_value: number | null;
  timber_value: number | null;
  improvements_value: number | null;
  basis_source: string;
  acres_covered: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimberAccountProductRow {
  id: string;
  account_id: string;
  product: string;
  unit: "ton" | "mbf";
  opening_volume: number | null;
  opening_basis: number;
}

export interface TimberAccountEntryRow {
  id: string;
  account_id: string;
  entry_date: string;
  entry_type: string;
  product: string | null;
  volume_change: number;
  basis_change: number;
  timber_sale_id: string | null;
  cost_id: string | null;
  memo: string | null;
  created_at: string;
}

export interface RoadGeo {
  id: string;
  organization_id: string;
  property_id: string;
  name: string;
  road_type: RoadType | null;
  notes: string | null;
  length_feet: number | null;
  miles: number | null;
  geom_geojson: MultiLineString | null;
  created_at: string;
  updated_at: string;
}

export type EasementType =
  | "powerline"
  | "pipeline"
  | "waterline_sewer"
  | "telecom_fiber"
  | "access_row"
  | "public_road_row"
  | "railroad"
  | "drainage"
  | "flowage"
  | "conservation"
  | "cemetery_access"
  | "construction_temp"
  | "solar_wind"
  | "other";

export type EasementRelationship =
  | "burdens_this_property"
  | "benefits_this_property";

// Easements (migration 0019; utility_easements before that): every
// recorded right someone else holds over the land, or that the owner
// holds over a neighbor (relationship = benefits_this_property, whose
// geometry may lie outside the property). Each is EITHER a polygon
// (boundary + generated acres) OR a line (geom + generated length).
// NOT the farm's own underground irrigation pipe (that is an asset).
export interface EasementGeo {
  id: string;
  organization_id: string;
  property_id: string | null;
  name: string;
  easement_type: EasementType;
  relationship: EasementRelationship;
  holder: string | null;
  recorded_ref: string | null;
  expiration_date: string | null; // null = permanent / indefinite
  width_ft: number | null; // informational on line easements
  elevation_ft: number | null; // flowage contour
  program: string | null; // conservation program / holder detail
  restrictions: string | null; // conservation restrictions notes
  emergency_phone: string | null; // shown tap-to-call; prominent on pipeline/powerline
  notes: string | null;
  acres: number | null;
  length_feet: number | null;
  miles: number | null;
  boundary_geojson: MultiPolygon | null;
  geom_geojson: MultiLineString | null;
  created_at: string;
  updated_at: string;
}

export interface AssetGeo {
  id: string;
  organization_id: string;
  property_id: string | null;
  asset_type: AssetType;
  name: string;
  year_installed: number | null;
  condition: Condition | null;
  estimated_value: number | null;
  notes: string | null;
  details: Record<string, string | number | boolean | null>;
  parent_asset_id: string | null;
  is_active: boolean;
  geom_geojson: Geometry | null;
  created_at: string;
  updated_at: string;
}

// Everything documents can attach to (map entities plus Phase 3 records).
export type DocumentEntityType =
  | EntityType
  | "tenant"
  | "lease"
  | "timber_sale"
  | "tax_statement"
  | "stand_activity" // migration 0045
  | "timber_account" // migration 0046
  | "cost_share_award" // migration 0047
  | "entity"
  | "organization"; // unfiled: entity_id = the organization id (migration 0024)

export interface DocumentRow {
  id: string;
  organization_id: string;
  entity_type: DocumentEntityType;
  entity_id: string;
  file_name: string;
  storage_path: string;
  content_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
  // Document vault (migration 0020): taxonomy, reviewed AI extraction,
  // and links to what the document describes or produced.
  doc_type: DocType;
  title: string | null;
  extracted: Record<string, unknown> | null;
  extracted_at: string | null;
  extraction_reviewed: boolean;
  ai_suggested_type: string | null;
  linked_easement_id: string | null;
  produced_boundary_type: string | null;
  produced_boundary_id: string | null;
  search_text: string | null;
  // Document pages (migration 0028): notes, the one-time title review
  // flag, extraction dates, and updated_at.
  notes: string | null;
  title_reviewed: boolean;
  extraction_history: Array<{ at: string; kind: string }>;
  updated_at: string;
}

// A superseded file kept when Replace file runs (migration 0028).
export interface DocumentVersionRow {
  id: string;
  organization_id: string;
  document_id: string;
  storage_path: string;
  file_name: string;
  content_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  uploaded_at: string | null;
  replaced_at: string;
}

// A document can apply to several properties (migration 0023);
// documents.entity_type/entity_id stays the primary attachment.
export interface DocumentPropertyRow {
  id: string;
  organization_id: string;
  document_id: string;
  property_id: string;
  created_at: string;
  evidence: string | null; // why the AI attached it (migration 0028)
}

// Every entity that can appear on the map or carry documents.
export type EntityType =
  | "property"
  | "parcel"
  | "field"
  | "pasture"
  | "wetland"
  | "pollinator_habitat"
  | "timber_stand"
  | "road"
  | "easement"
  | "asset"
  | "cemetery"
  | "maintenance_issue";

// Cemeteries (migration 0032): a small land-use plot or a single marker
// inside farmland. Polygon or Point; acres only for polygons.
export interface CemeteryGeo {
  id: string;
  organization_id: string;
  property_id: string;
  name: string;
  notes: string | null;
  acres: number | null;
  geom_geojson: Geometry | null;
  created_at: string;
  updated_at: string;
}

// Maintenance issues (migration 0032): problems that need attention,
// their own layer. A pin, a line, or an area; open or resolved.
export type MaintenanceIssueType = "wash" | "sinkhole" | "broken_terrace" | "road_washout" | "other";
export type MaintenanceSeverity = "low" | "medium" | "high";
export type MaintenanceStatus = "open" | "resolved";

export interface MaintenanceIssueGeo {
  id: string;
  organization_id: string;
  property_id: string | null;
  field_id: string | null;
  issue_type: MaintenanceIssueType;
  label: string | null;
  notes: string | null;
  severity: MaintenanceSeverity | null;
  status: MaintenanceStatus;
  resolved_at: string | null;
  acres: number | null;
  geom_geojson: Geometry | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
