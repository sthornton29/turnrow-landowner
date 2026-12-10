# Turnrow Landowner: Project Summary

2026-12-09, later the same day (COURTHOUSE PACKET, TAX BY PROPERTY, OWNERS
AND SHARES, REIMBURSEMENTS, RECEIPTS AND THE ACCOUNTANT'S REPORT; migration
0057 applied to the live database that evening with Stuart's go-ahead,
before the code went to main: the order matters, because the statement
upload now writes tax_statements.source_pages). Stuart asked for four
things. (1) COURTHOUSE
PACKET, /taxes/packet (anyone who sees the statements): for one tax year,
entity and county, a summary of every parcel on the bills (parcel number,
our name, property, acres, appraised, tax, statement totals, parcels on no
statement) followed by the scanned statements with our name for each
parcel written on a copy in red beside its block; the stored file is never
changed. lib/taxPacket.ts builds the packet (name = parcels.name, else the
property's); components/taxes/taxPacketPdf.ts makes the PDF (jsPDF summary
through components/taxes/pdfSheet.ts, pdf-lib copies the statement pages
and draws the names, rotation and crop box handled); a box unticks the
names for scans already marked by hand. The scanned pages print statement
by statement in the summary's order, whatever order they were scanned in
(packetPageOrder). WHERE a name goes comes from a new
read, /api/extract kind "tax_locate" (app/api/extract/taxLocateCall.ts,
claude-opus-5-5, one page image per request, structured output, refusal
and truncation answered 422): the browser renders each stored page at the
largest size the model does not shrink (lib/taxLocate.ts locateRenderSize),
the model returns each parcel block's printed numbers and a blank spot
beside it, blocks are matched to lines by printed identifier (never the
account number), and the place is saved once as fractions of the page
(tax_statement_lines.note_page/note_x/note_y/note_width; tax_statements.
source_pages and located_at), so a page is read one time, by an admin
pressing "Find the parcels on the scans" ("Search again" per file). New
uploads save source_pages at confirm. (2) BY PROPERTY: the by-entity table
on Property Taxes opens each entity into its properties (arrow, or "Show
every property"), and with one entity picked it becomes "by property"
with a total; personal property and unmatched lines get their own rows;
tax billed under another entity than the property's is shown where it is
billed and noted on the property's row (lib/taxByProperty.ts taxRollup;
property rows always add to the entity row). (3) OWNERS AND SHARES,
/taxes/owners (admins): owners are the PEOPLE behind a tract (tables
owners, property_owners with share_pct); shares short of 100% are flagged,
never normalized. A payment can be marked "Paid personally by" an owner
(tax_payments.paid_by_owner_id) in the payment form, the batch bar and
under Details. REIMBURSEMENTS, /taxes/reimbursements (admins): what each
co-owner owes the one who paid (payment spread to lines by tax, line to
parcel to property, property split by shares; personal property, unmatched
lines and properties with no owners stay with the payer), paybacks
recorded per payment oldest first (tax_reimbursements), a one-page PDF per
co-owner (lib/taxOwners.ts, components/taxes/ownerTaxPdf.ts). (4) RECEIPTS
AND THE ACCOUNTANT: a receipt file can be added to a payment
(tax_payments.receipt_document_id, a Documents row of type tax_receipt;
one master receipt can stand behind many payments; deleting a statement
moves a receipt other bills still use). /taxes/accountant (admins): by
calendar year PAID and owner, what each paid the county, the co-owners'
share of it, their own share of what a co-owner paid, what moved between
them, and receipt on file or not; the PDF appends the receipt files. It
says in print that what is deductible is the accountant's call. RLS in
0057: owners readable by every member and written by admins;
property_owners read follows the property, admin writes;
tax_reimbursements admins only (lib/entityScopePolicies.test.ts covers
all three). On a database without 0057 the three owner pages show a
"needs a database update" notice and everything else works as before. Help:
taxes.md, tax-report.md, new tax-packet.md, tax-owners.md,
tax-reimbursements.md, tax-accountant.md. Assistant schema carries the new
columns and tables. VERIFIED: lib/taxLocate.test.ts (22),
lib/taxPacket.test.ts (10), lib/taxByProperty.test.ts (7),
lib/taxOwners.test.ts, 1224 tests pass, tsc clean, next build OK. On
localhost against the live data, after 0057: "Find the parcels on the
scans" run on all 18 scanned 2026 files (24 statements), all 75 parcel
names placed; packets downloaded for Martin Trusts (4 pages, 6 names) and
Albemarle Corporation in Lawrence (27 pages, 56 names). In the Albemarle
packet every one of the 56 typed names was measured against the scan
under it: none sits on print or on the handwriting already there; one
very long name (the McGregor tract's) runs across a thin form rule and
stays readable. The first download showed the pages in scan order while
the summary promised its own order; fixed (packetPageOrder) and
downloaded again. By-property rows add to each entity (Albemarle 60 of 61,
$18,308.79). The three owner pages load empty. Reimbursement and
accountant PDFs were checked only with made-up owners. NOT VERIFIED: the
owner, reimbursement, receipt and accountant screens with real rows (no
owners entered yet). NOTES: the 2026 scans already carry the names in
Stuart's red handwriting with an L-number in front ("L-03 N. Hill Field");
parcels.name has no L-number. The live data has parcel 02 04 18 0 000
007.000 twice under Rockhouse-Morgan; the packet's missing list shows
both.

2026-12-09 (PARCEL NAMES, LAND ON EACH STATEMENT, COVERAGE COUNT;
migration 0056 applied to the live database, code pushed to main). Stuart
uploaded six 2026 Lawrence notices (one scan, accounts 911007, 311600,
51560, 8060, 822180, 51550, $2,634.30); all six read right against the
scan (every account, parcel, PPIN, appraised value and tax), reconciled,
matched by identifier. He asked why Martin Trusts read "7 of 6". CAUSE:
the 2024 Edgehill bill (account 8060, printed "MARTIN DONIE NEAL") was
name-matched on 11/9 to a Martin Trusts alias, which registered account
8060 to the trusts and saved that spelling as a trusts alias; the 2026
bill (printed "MARTIN VIRGINA LARKIN MARTIN ELLEN PRATT CARLSON D", which
is VLM/EPM/DMC, the entity of the Edgehill property) took the registry
pre-label and learned its spelling under the trusts too. The by-entity
"covered" count used the STATEMENT's entity while "parcels" used the
PROPERTY's, so Edgehill counted for the trusts (7) but not in their 6,
and VLM/EPM/DMC read 0 of 1. DATA (approved): account 8060 registered to
VLM/EPM/DMC, the 2024 and 2026 statements moved to it, the 2026 spelling
moved to VLM/EPM/DMC, the "MARTIN DONIE NEAL" alias deleted (before-state
kept in the session scratchpad). CODE: (1) lib/statementLand.ts: a
parcel is covered when any statement line links to it whatever entity
the bill is filed under; an entity's count is its own covered parcels
(never more than it has); the tile and the missing list use the same set.
(2) parcels.name (0056; parcels_geo recreated with it, the map panel
saves every field it shows): the owner's name for the parcel, editable
with Edit on parcel/property/Parcels pages and in the map panel. Loaded
for 71 of 89 parcels from S:\Property Taxes-Land Ownership
Information\2026 Property Tax List.xlsx, sheet "2020-2026", Description
column (older sheets fill gaps; two multi-row descriptions joined from
the 2016 sheet; two matched by hand: 07 04 19 0 200 001.001 "Railroad-mid
Field, Triangle" and 06 06 23 0 000 001.000 "Redd Farm - FSA 3309"). No
name in the sheet: the 7 Phinizy and 2 Sledge parcels, Blythe 05 07 25 0
000 008.000, and the 2nd to 4th parcels of Betts Place, Mitchell, Redd
and Rockhouse accounts (the sheet names only the first row of an
account). (3) Property Taxes statement rows show the land on the bill:
each property (bold, linked) then its parcels' names, a repeated name
counted once, a name equal to the property's left out, unnamed counted
("Betts Place: Betts Place - FSA 167 and 3 more parcels"); Details lines
show the name over the number; missing list, match picker, Past due list
and upload review name the land. (4) An amber note on a statement whose
property is assigned to another entity than the bill, and the same note
under Entity in the upload review. (5) Changing a statement's entity
under Details now re-registers the account and moves the printed
spelling from the old entity (components/taxes/taxLearn.ts
reassignStatementEntity; No entity forgets both); before, only the
statement changed and next year's bill came back under the old entity.
Assistant schema/tax tool carry the name. Help: taxes.md, parcels.md.
VERIFIED: lib/statementLand.test.ts (12), components/taxes/taxLearn.test.ts
(5), 1170 tests pass, tsc clean, next build OK. Still open: no 2025 bill on
file for Edgehill, none for 2024/2025 Riverfront; 2026 bills not yet on
file for VLM/DMC (Mitchell, Phinizy), Rockhouse, WST (Sledge), VLM (Redd),
and Blythe 008.000 (never on a bill); the app has parcel 02 04 18 0 000
007.000 twice under Rockhouse-Morgan.

2026-11-20 (PERSONAL PROPERTY BILLS; migration 0055 applied to the live
database and the code committed and pushed to main that day). Stuart
sent the 2026 Lawrence notice for account 14620 (ALBEMARLE CORP, parcel
00-00-00-0-000-000.000, PPIN 1020, exemption PP, $36.19 on a $7,651
value; he writes "Contents Within Business" on it by hand) and asked for
an elegant way to handle bills that attach to no parcel. The reader
already typed them personal_property and nothing had to be matched, but
the bill had no home: it read "1 line" under an account number, its tax
sat with unmatched lines under "Not tied to a parcel" in the tax report,
and nothing would notice a year's bill never arriving (parcel coverage
cannot: no parcel waits on it). Five years of this account were on file
(2021 to 2025) with no 2026. BUILT, rules in lib/personalProperty.ts:
(1) tax_statements.label (0055), "What it covers" in the owner's words.
One label per county account (county + account number, state left out
on purpose): saving it under Details or in the upload review writes it
to every year's statement on the account, and the next upload on that
account arrives with it filled in. Any statement can carry one. The
reader still ignores handwriting; the label is typed once. (2) A
statement whose every line is personal property is marked Personal
property on the Property Taxes page and in the upload review, which
explains there is no parcel to match. (3) A Personal property section on
the Property Taxes page, one row per account: label, entity, the last
year billed against this year with the change, this year's value, paid
status; an account billed last year with nothing on file this year is
listed first as Not on file with an upload link (flagged for that one
year only; a bill with no account number is never called missing). The
section follows the entity filter and, like the lines, shows for admins
only (row level security hides personal property lines from other
members). (4) The tax report's by-property table and paid-by-year table
give personal property its own row (PERSONAL_PROPERTY_ROW), apart from
"Not tied to a parcel", which is now only lines still to match; a
member who cannot see the line still sees that share as not tied to a
parcel. Income still routes personal property to Unassigned. VERIFIED:
lib/personalProperty.test.ts (13), taxReport tests updated; a scripted
browser signed in as a scratch admin uploaded the REAL statement through
the upload screen against a local dev server (22 checks: read as
Lawrence 2026 account 14620 $36.19 personal property, Ready with nothing
unsure; label saved and copied to the account's other years; section,
statement row, Details edit, tax report row; a second upload arrived with
the label filled in); scratch org, user, and stored files removed. 1153
tests pass, tsc clean. Stuart's own 2026 bill for 14620 was NOT uploaded
or labeled by me. Help: taxes.md (Personal property bills), tax-report.md.

ALSO 2026-11-20, data only (after the entry below): the fourth Dupes
parcel 06 01 12 0 000 002.001 (PPIN 956810, account 856470) was created
from the part of the Dupes outline no parcel covered (36.7 ac; the
county's map never drew the split, it is still inside Brackin Farms'
002.000) and matched for 2021 to 2026, the two 2023 bills combined into
one $89.40 line; 25 lines from 2021 to 2025 were matched to the five
parcels imported that day; Albemarle-Trinity's outline was put back
after its Courtland lot was moved to the new Downtown Courtland
property, and Sykes Pond and Shop Area took in the parcels imported
minutes before the fix deployed. Still unmatched: account 215450 TMLLC
(PPIN 958680, six years, importable from the county), account 871470
(PPIN 957521, 2021 to 2025), one 2024 additional bill on 386910. The
service role cannot insert parcels (the parcel-number trigger needs the
private schema): the Dupes parcel went in through the app's file import.

2026-11-20 (IMPORTED PARCELS NOT ON THE MAP; migration 0054 applied to the
live database and the code committed and pushed to main that day).
Stuart imported two parcels from the Property Taxes page's "Import this
parcel" prompt (07 09 30 3 102 030.000 into Albemarle-Trinity, 07 09 31 0
000 002.000 into Shop Area) and neither showed on the map. Both were
saved correctly with their county boundaries. Cause: the map draws
PROPERTY outlines and the Parcels layer starts off (LAYER_DEFAULTS in
components/map/MapView.tsx, deliberate), and the county import left the
property's outline alone: "Set property boundary to merged outline"
starts unticked for a property that already has a boundary, so a drawn
or surveyed boundary is never replaced without asking. A parcel added
that way sat outside its property's outline (0% inside, checked) and was
nowhere to be seen. FIX: a property that already has a boundary now
GROWS to take new parcels in. Migration 0054 adds
add_parcels_to_property_boundary(property, parcel ids): unions the named
parcels of that property into its boundary, changes nothing already
inside it, skips a parcel the boundary already covers (90% or more, so
the county's version of land a drawn boundary already holds adds no
slivers), SECURITY INVOKER. The import panel
(app/(app)/import/county/CountyImportClient.tsx, rules in
lib/importBoundary.ts) shows, for a property WITH a boundary, "Property
boundary:" with three choices: Add these parcels to it (default),
Replace it with the outline of all its parcels (the old ticked box,
still warns), Leave it as it is (warns that the parcels show only with
the Parcels layer on). A property with no boundary keeps the ticked
checkbox. "View on map" and "Done, view on map" now zoom to the parcel
when exactly one was imported (the selection outline shows with the
Parcels layer off), else the property. Opened from the Property Taxes
page (importParcelHref passes from=taxes and the year), the import's
toast also offers "Back to Property Taxes", where the line waits with
the new parcel picked. The upload review's "Create the parcel..." note
now says such a parcel has no boundary and will not show on the map.
DATA: the two properties' outlines were extended with the new function
(Albemarle-Trinity 57.60 to 58.04 ac, Shop Area 1689.32 to 1691.59 ac);
both parcels now lie 100% inside. Their two tax lines (35460 line 1,
8080 line 45) were still unmatched, and four more 2026 lines name
parcels not in the account (PPIN 956810, 958305, 958428, 958897).
VERIFIED: lib/importBoundary.test.ts (7); lib/propertyBoundary.live.test.ts
(BOUNDARY_TEST=1, scratch org through an admin's own session, deleted
afterward); a scripted browser signed in as a scratch admin pressed
Confirm and import for all four cases against a local dev server (17
checks); both parcels seen on the live map; 1140 tests pass, tsc clean.
Help: import-county.md and taxes.md.

2026-11-19 (TAX READER: WHAT "UNSURE" MEANS; committed and pushed to
main that day). The three 2026 Lawrence
notices for Albemarle (account 8080 with 45 parcels, 35460, 856470) were
read with every number right and the appraised value marked unsure, which
kept each statement out of "Confirm all ready". Cause: the instructions
said only "list every field you are unsure about", so the reader listed
fields it had left blank because the notice does not print them (assessed
value, ratio, due dates with no year) and the one printed "APPR VALUE"
because the notice does not say market or current use. FIX, in
app/api/extract/taxTools.ts only (UNSURE_RULE and the VALUES part of
TAX_STATEMENT_PROMPT): a mark is for print that could not be read; a
field the bill does not print is null and never listed; a printed value
that cannot be read at all is null AND listed; clear text is never listed
for being odd, misspelled, or cut short by the county. appraised_value is
the line's main value (the appraised label, else the market value, which
then fills both fields); market_value and current_use_value come only
from their own labels. authority_name is the office without the
officeholder's name. TRIED AND REMOVED: dropping marks on blank fields in
code. On a copy of a notice with the appraised value smeared out, the
reader left it null and listed it, and that check threw the mark away. Do
not add it back. CHECKED with the live reader: 8080 reads 45 lines that
equal an independent transcription and add up to 14,820.56, with no marks,
every run; 35460 and 856470 no marks; damaged copies (value smeared, pen
over the value, tax smeared) are marked every run. The four fixture
snapshots were rewritten with the new instructions (17 statements, same
numbers, 2 descriptive marks left where there were 61) and
lib/taxFixtures.test.ts gained two tests (Lawrence: appraised filled and
nothing marked that the notice does not print; Morgan: the market value
is also the appraised value). One wording along the way left Morgan's
appraised value blank and the tests still passed, so a change to the
reader's instructions means re-running the fixtures and reading the
snapshot diff value by value (fixtures/tax-statements/README.txt;
TAX_FIXTURES_DIR reads PDFs in a folder outside the repo).

2026-11-14 (PRE-ROLLOUT REVIEW before inviting the rest of the family;
LIVE since that afternoon: migrations 0052 and 0053 APPLIED, main
deployed, the live isolation test passed). Eight read-only section
reviews, then fixes. Where this entry disagrees with older text below,
this entry is current.

SAME AFTERNOON, AFTER IT WENT LIVE. Data corrected: the two tax year 2026
Morgan statements (accounts 1066 and 678) carry due 2026-10-01 and
delinquent 2027-01-01; the 2023 Lawrence statement for account 311600 now
adds up (the bill lists three parcels a second time on page 2, and those
amounts were added to their lines: 312.00, 313.80, 338.40, plus 68.40 =
1,032.60). Left as they are: Colbert 2020 to 2023 have no lines because
those notices are postcards that print only a total and "Parcel Count 2";
the 42 unmatched Lawrence lines are 9 parcels that are not in the app;
27 income records still read Check. FARM SYNC: at 18:00 UTC that day,
before the deploy, Turnrow Grain answered all three connections with no
fields and no farming entities (the 12:00 UTC run was normal; the cause
is on the farm side). The sync never deletes, so the 2026 crop rows
stayed, but each connection's entities went to [] and three stand-in
tenants named "Turnrow Farm" were made. They were removed, and
syncTenantsFromEntities now makes the whole-operation tenant only for a
connection that has no tenant at all (lib/farmSyncTenants.test.ts).

SECURITY. (1) assistant_query (0022) could be called over REST by any
signed-in account, even one with no organization (signup is open at the
auth level), and its word denylist did not stop set_config() or
query_to_xml(): a SELECT could change the role or the JWT claims that row
level security trusts and read any organization's rows. Reproduced in a
throwaway Postgres against the 0022 function body. FIX: an ALLOWLIST of
callable names (lib/assistantSql.ts ALLOWED_CALLS, the same array in the
0052 function; assistantSql.test.ts fails if they drift), no double
quotes, no schema prefixes other than the app's own, no pg_ names. Known
limit: any double quote is refused, JSON literals included. (2) 0052 also:
storage.objects select/delete policies follow the documents table (admin,
or the uploader, or a visible documents / document_versions row points at
the object), assistant_usage is select-own / insert-own only, accept_invite
needs email_confirmed_at. (3) lib/apiAuth.ts requireOrgApi(): EVERY route
under /api needs a signed-in member of an organization (adminOnly() for
farm connect, checked before the one-time share code is redeemed);
price-recipe and timber-scan/vision gained the hourly limit (kind
"extract") and input caps; proxy.ts answers a signed-out /api call with a
JSON 401. (4) Route errors are plain sentences; upstream text goes to the
log. RLS_TEST=1 npx vitest run lib/entityScope.live.test.ts tries the
escapes and file access against the live project; it passed after 0052
was applied.

0053: the five composite ON DELETE SET NULL keys that had no column list
(payments.expected_payment_id, timber_sales.buyer_tenant_id,
assets.parent_asset_id, field_mappings.local_field_id and
local_property_id) nulled organization_id and so REFUSED the parent
delete; recreated as SET NULL (column). remove_member(target): admin-only,
same org, never yourself; clears organization_id, role, and entity_access.

SHARED HELPERS (use these, do not reinvent). lib/format.ts: formatDate
("Dec 10, 2026"; date-only values never shift), formatDateTime, todayISO()
(the Central date; the server is UTC), plural(), APP_TIME_ZONE. No screen
prints a stored date (2026-12-10) or a bare toLocaleDateString() any more;
keep it that way.
lib/dbErrors.ts friendlyDbError(error, fallback): raw database text never
reaches the screen. lib/auth.ts requireOrg() also returns isAdmin;
requireAdmin(fallbackPath) gates /leases/new, /timber-sales/new,
/taxes/upload. lib/safeNext.ts safeNextPath() for every redirect target.

SIGN-IN. /forgot-password and /reset-password (also "Change password"
from Settings); resend confirmation from the sign-in form; show/hide
password; login keeps ?next= (proxy.ts sets it); /auth/callback reports
link_expired / link_failed and sends a recovery link to /reset-password
from the exchange's redirectType; /auth/confirm verifies a token_hash (any
device; needs the Supabase email templates pointed at it); proxy forwards
/?code= to the callback. Onboarding shows the signed-in email and a "check
again" link. Settings: AccountPanel (own name, password), MembersPanel
(one Save per member with a result line, Remove from account, invite needs
an entity for a user, shows the sign-up link to send: the app has never
emailed invitations), wider admin-only records notice. app/(app)/
not-found.tsx, error.tsx (props are { error, retry } in this Next),
loading.tsx; app/not-found.tsx; app/global-error.tsx.

LEASES AND INCOME. Rent is expected only for schedule installments whose
due date falls inside start_date..end_date (lib/leaseLogic.ts termPlan,
rentDueYears, rentShareDue; a first-year installment dated before the
start is kept when the term would otherwise hold fewer than its lease
years, so a Feb 1 to Dec 31 lease is unchanged). Status no longer gates
projection: an expired or terminated lease keeps the expected rent of its
term. isLapsedExpectedRow: on such a lease an unpaid generated row for a
LEASE YEAR after the year it ended stops counting (by lease year, never by
due date: the crop share lease's final settlement is due the July after it
ends); Income, the lease breakdown, Home, and the ops brief share the
rule. planScheduleRefresh matches a paid row to its installment by
position when its label or date was edited; refresh inserts before it
deletes; isoDate clamps to the month; percent schedules that total 100 add
to the cent. tenantAutoFill removes a crop's entries under a practice the
tenant no longer reports (irrigated + dryland collapsing to blended at
harvest double counted). outstandingTotal sums per line. income_records
with basis accrued or calculated are NOT received (YearTotals.unconfirmed;
shown apart; a select on /income/records marks one received).
newestBenchmarks filters to the program year first.

TAXES. lib/tax.ts draftDates / statementDateProblem: due and delinquent
dates must fit the tax year (bills that print no year made the reader
guess; two 2026 Morgan statements were saved with 2025 dates, since
corrected in the data); taxTools.ts tells the reader to return null
instead. lastDayToPay (delinquent_date is the first late day),
allocationBasis (payments spread over the whole statement, not the lines
a member can see). Taxes page opens on the latest year with statements and
lists past-due statements of any year; outstanding is per statement.
Report: missing-bill finding fires per parcel from Oct 1, "No {year} bills
on file", deadlineText, duplicate parcel copies map to the kept one, lines
with no parcel follow the statement's entity. Matching is county-scoped;
receipt, bill, and duplicate numbers are never learned. Protest packet:
acreage ground only when the county exceeds the deed, same-entity
comparables, hedged wording, worksheet line. taxChange decomposes only
when both years printed the same kind of value. Upload: "Confirm all
ready" skips statements with an unsure mark on a money, date, year, or
parcel field (descriptive fields still ring amber).

TIMBER. depletionPlanForSale: depletion per tax year of the settlements,
never above basis (depletionOverBasis); productsStrandedBySplit blocks a
product change that would strand entries; a type change keeps the other
type's terms and the summary counts settlements and payments together;
checklist lines for sales with no stands, unlinked selling costs, costs on
work not done, off-year selling costs; manual percentages apply only at
100 (else by acres with a warning); collapseLoads skips total rows and
nets corrections; findDuplicateSettlement. Timber Scan: lib/timberScan/
proposals.ts withoutSavedStands trims a cached scan; candidateYears starts
at last year; one 50 second budget.

MAP. Phones: Layers button + Add (layersOpen). components/map/editModes.ts
replaces both select modes: a shape is never dragged as a whole, Delete
point (lib/geo/vertexDelete.ts). Edit boundary zooms in on the shape
(only ever in). Property delete lives on the property
page (admins, typed name, full cascade list). RowEditor patches only keys
on the row. lib/geo/normalize.ts stripToXY and fitBoundsOf; parse rejects
non lat/long files. Per-layer load errors keep the last rows. New
properties ask for the holding entity.

FARM DATA. syncCropYear runs the current AND prior crop year every run
(sync_detail gains year, production, prior); a failed /production pull
leaves the harvest columns alone (buildPlantingOnlyRow). Ignored fields
leave every total (withoutIgnoredFields). Suggestions need a name signal.
mergeEntity moves tax statements, entity_accounts, timber_accounts,
cost_share_awards, income_records, and entity_access.

DOCUMENTS. Uploads never resume from an earlier attempt and a row is
inserted only after storageObjectExists; deleteDocumentEverywhere deletes
the row first and keeps a file another row shares; large photos are read
from a downscaled copy (readerCopy); mergeExtracted instead of replacing
extracted; the list page ships a search line, not extracted. Plotter:
curves continue the prior course, parseAngle, metersPerDegree(lat),
aliquot clauses with extra words warn instead of plotting as if absent,
the point of beginning must be confirmed, typed REPLACE / SAVE.

SECOND PASS (what the help audit turned up in the app itself). A member
who is not an admin is no longer offered what the database refuses: New
property and Create new entity (plotter, county import), + New entity and
No entity (EntityPicker canCreate), Not mapped / Ignore this field (field
mapping), Add document on a tenant (EntityDocuments canAdd), Delete
statement, and /taxes/reread (requireAdmin). Removing a cost-share
payment, a bid, or a selling cost confirms first, as does marking an
income record received. County import: the merged outline runs only for a
property whose own parcels were added or updated (updatedOnTarget). A
Cruised entry can be tied to a sale (lib/standActivities.ts linksSale).
Government payments: a row with no rate reads "no estimate yet, counted as
$0.00" and lib/gov/govProjection.ts gives the real reason (nothing passes
arcFlatRatePerAcre, so "flat estimate" was never true). Tax payments in
lib/income.ts and on the parcel page follow the bill (the part with no
line in view stays in Unassigned), so a member's paid figures match an
admin's. The map's Crops layer, the panel's farm activity, and the ag
field page show ONE season (seasonYear: this year once planted, else last
year) and name it. components/gov/AdminProgramParams.tsx rows are keyed by
year and save only a changed number (a year switch used to leave last
year's numbers in the boxes, and a tap out saved them under the new
year). PaymentsSection takes the lease and marks rows after an ended
lease "No longer expected". The Import page box accepts dropped files.
The RMA crop on a lease is a list of the five RMA crops.

STILL OPEN after the second pass: timber income on the Income page splits
by stand acres even when the sale uses manual percentages (lib/income.ts
sharesFor); a pay as cut sale cannot record an advance (needs settlements
that draw it down, not a relaxed guard); answering "Not enrolled" drops
the current use finding and its deadline (lib/taxReport.ts ~427);
changing a statement's entity leaves entity_accounts with the old one;
is_homestead is stored and unused; an income record marked Received
cannot be set back, and Add a record cannot enter an owed one;
auto-fill fills a blank price even when the method is Manual (a typed
number is never replaced); farm_connections.last_error keeps the raw
reason on purpose (farmSyncScopes.test.ts) and is shown as is; a property
made by file import gets no entity; the ops replay check is not a claim.

HELP. Every topic in docs/help was checked against the code on 2026-11-14
(34 corrected; signing-in, tenants, parcels, ag-fields, wetlands,
pastures, pollinator-habitats, cemeteries, and roads added; 43 topics, so
every page has one). lib/helpMarkdown.tsx also renders "1. " numbered steps. The help
chat (app/api/support-chat) sends the rules and the digest as one cached
system block and the current page's topic as a second, uncached one: the
digest is about 170 KB, so keep anything that changes per request out of
the first block. Some help sentences are true only once 0053 is applied
(a deleted expected payment keeps its money as unscheduled payments; a
deleted tenant's timber sales keep the buyer's name).

DEPENDENCIES. next 16.4.6 (advisories against 16.0.0 to 16.4.0) plus npm
audit fix; "lint" is now tsc --noEmit. xlsx 0.18.5 still carries two
advisories (the fix is published only on the SheetJS CDN): undecided.

OPEN, FOR A DECISION: whether 'user' members should be able to delete
(they can today); admin-only writes on tenants, farm_marketing_prices,
county_tax_defaults; a member's share of a lease or timber sale that spans
entities (needs a definer function for total acres); rent paid after New
Year stays outstanding in the old year; government share year window and
acre denominator; expense_share_pct is stored and unused; timber summary
ignores the account's taxpayer; settlement deductions cannot be recorded;
viewport (maximumScale 1 stops iOS zooming on input focus, and blocks
pinch zoom on Android); 1,000-row reads are not paged.

2026-11-09 (HISTORICAL INCOME, migration 0051, LIVE, commit 22778c3).
income_records: income received outside a lease payment or timber
settlement (year, received_date, period text, payer, payee_name,
entity_id, property_id, income_type farmland_cash_rent | share_rent |
hunting | timber | solar | tower | commercial_rent | government | other,
amount, basis received | accrued | calculated, confidence, needs_review,
source, notes, import_key unique per org); RLS follows the property, else
the entity (user_entity_ids), else admin only. lib/income.ts: IncomeType
gains "other" (solar, tower, buildings); records count as RECEIVED in their
year (recordIncomeType maps cash/share rent to agricultural); a record with
an entity and no property allocates to entityUnassignedKey(entity) so entity
filters still count it (the Income page adds those keys to the scope and
shows "Not tied to a property"); timber sales on stands with no acres
(undrawn) now split equally across their stands instead of falling to
Unassigned. /income/records (filter by year, entity, type, needs a check;
inline entity/property/type fixes; add; delete), linked from the Income
page; property pages show "Earlier years" and a ten-year average. The
assistant's income summary no longer double counts government payments.
LOADED 2026-11-09 by scripts/backfill/income_backfill.mjs (gitignored;
dry/load/remove; import_key prefix hist-income-2026-11-09:) from
docs/research/2026-11-09/historical-income.csv: 308 records 2006-2026,
$11,571,113, 27 marked Check. Skipped: timber already in timber sales
(2006 Woodall, 2020-21 Tidwell, 2024 and 2025), negative TIMBER SALES rows
(forestry costs), a 2006 internal transfer; 2007 Albemarle ledger timber
loads as one remainder row (217,386.02 less the 33,206.68 Hwy 33 sale).
F. Gilchrist (FSA 7296) rows filed under Shop Area; Norfolk Southern rent
typed tower; Redd trust rows before VLM keep no entity. Equipment rent
stays out (Stuart's ruling).

2026-11-09 (PROPERTY TAX REPORT finished, migration 0050, LIVE, commits
43b65b2 and 79bd499). 0050: ADOR CU-2027 table, Morgan millage verified
(37.4), tax_valuation_notices (30-day Board of Equalization protest clock
on the report), tax_statement_lines value columns (market, current use,
land, improvement, ratio, district, millage, timber acres, values_read_at)
filled by new uploads and /taxes/reread (re-read stored bill files, review,
save values only). Report adds values on the bills with what current use
saves, tax paid by calendar year for the accountant, and a per-parcel
protest packet PDF (lib/protestPacket.ts, components/taxes/
protestPacketPdf.ts: grounds, county record, bill history, comparables, CU
table, checklist, draft letter). Re-read run 2026-11-09: Lawrence 2022-2025
and Colbert notices print one value only; Lawrence 2021 and Morgan print
market value (61 lines filled).

2026-11-09 (PROPERTY TAX REPORT, migration 0049, LIVE). /taxes/report, linked
as "Tax report" from the Taxes page (research: docs/research/2026-11-09/
research-property-tax.md). 0049: tax_current_use_values and tax_millage_rates
(platform reference, read all / write platform admin; seeded ADOR CU 2023-2025
and millage Lawrence 01 = 30, 04 and 06 = 37, Colbert 01 = 30, all verified to
the penny against the county records, plus Morgan * = 37.4 unverified);
parcel_valuations (yearly copy of parcels.attributes keyed by the record's own
year, written by trigger parcels_snapshot_valuation on every attributes change;
seeded from current records); parcels.current_use_status and is_homestead.
lib/countyRecord.ts reads Lawrence/Colbert KCS and Morgan layers into one shape
(KCS CLandValue is the taxable land value; Morgan uses AssdValue/ratio; first
POSITIVE acreage). lib/taxReport.ts: bottom line (tax, change measured on TAX
because statement appraised values mix market and CU across years, paid,
per acre, share of income in Turnrow), findings ranked act/ask/tidy with
dollars and deadlines (not on current use with savings range, missing bill,
unpaid/delinquent, line far from the county figure, bill does not tie out,
acreage mismatch, owner name differs, tax up >15%, timber acres gap, tax vs
income, duplicate parcel, unmatched lines), per-parcel CU and acreage table
with owner overrides, per-property benchmarks with a 6-year tax trend, next
year's bills from the county records, deadlines, and sources. The old Tax
change report's "10% = current use" wording was corrected (Class III is farm,
forest, or home at CU or market). Help topic tax-report.md.

2026-11-09 (TIMBER RECORDS stage 4: SALE STEPS, migration 0048, LIVE).
timber_sales gains stage (planning, cruise, marketing, contract, harvesting,
closeout, complete; null = effectiveStage() reads it from status, contract
date, settlements, closeout), forester_name, forester_fee_pct, min_bid,
bid_date, harvest_start/end, closeout_date, deposit_returned_date,
reforestation_due, form_1099s_received/amount, and checklist jsonb (item key
-> yes|no|na). timber_sale_bids (bidder, amount, received_date, is_winner),
entity-scoped through user_accessible_timber_sale_ids(). lib/timberSaleSteps.ts
holds the stages with plain goals, 28 checklist items by stage (incl. the
contract clauses from ACES FOR-2101 and AFC), stageProgress, analyzeBids
(high, low, spread, meets minimum, winner), foresterFee, and
afterHarvestSuggestion (replant after clearcut/salvage, burn after a
thinning). components/timber/SaleSteps.tsx renders on the sale page under the
header (TimberSaleDetail gained a workflow slot): stage bar with progress,
move-to-stage, each step's checklist and fields, sealed bids, selling costs
(timber_costs selling_expense with timber_sale_id and no activity; feed the
basis page and tax summary), and on Done links to record depletion per
property plus Schedule replanting / Schedule the burn (planned
stand_activities via save_stand_activity). Help: timber-sales.md "Sale steps".

2026-11-09 (TIMBER RECORDS stage 3: COST-SHARE, REPLANTING DEDUCTION, TIMBER
TAX SUMMARY, migration 0047, LIVE). cost_share_awards (property, entity,
program eqip|csp|crp|afc_spb|longleaf|other, contract number, status, dates,
approved_amount, acres, practices, obligations_until) and cost_share_payments
(received_date, amount, practice, sec126_choice exclude|include|undecided),
entity-scoped through private.user_accessible_cost_share_award_ids();
timber_costs.cost_share_award_id (save_stand_activity carries it; the cost
row in ActivityForm picks the property's contract); documents attach as
cost_share_award. lib/reforestation.ts: Sec 194 per property per year
($10,000 expensed, none for entity_type trust; the rest amortized over 84
months, 1/14 + 6 x 1/7 + 1/14), excluded Sec 126 cost-share netted against
the linked costs earliest first, deductionForYear, recapture dates (194: 10
years, 126: 20). lib/timberTaxSummary.ts builds one entity-year: sales
(proceeds dated in the year x the property's share, selling expenses,
depletion, gain, holding period from the timber account, form hint 8949/D for
lump sum, 4797 Part I for pay-as-cut), replanting deduction per property,
cost-share received with choices, other costs, totals, Form T flag, and a
checklist (no basis, no depletion, undecided cost-share, not-sure costs,
unknown holding period, trust). Pages: /timber/cost-share (+ [id] with
payments, linked costs, contract documents) and /timber/tax-summary?year=&entity=
(print to PDF, CSV). Timber page header: Timber basis, Cost-share, Tax
summary, Timber sales. Help topics cost-share.md and timber-tax-summary.md.
Note: "Martin Trusts" is entity_type llc, so it gets the $10,000 expensing;
flagged to Stuart. Migrations are now pushed by Claude through the linked
CLI (allow rule in the gitignored .claude/settings.local.json).

2026-11-09 (TIMBER RECORDS stage 2: TIMBER BASIS, migration 0046, LIVE).
timber_accounts (one per tract, held by an entity: acquisition_type
purchase|inheritance|gift|transfer|unknown, acquired_date, total/land/
timber/improvements value, basis_source, acres_covered),
timber_account_products (opening volume and basis per product, or one
'all_timber' pool; volume may be unknown), timber_account_entries (the
ledger: depletion, capitalized_cost, volume_adjustment, casualty_loss,
other; timber_sale_id, cost_id). Balances are never stored:
lib/timberBasis.ts sums them (accountBalance), proposes depletion from
settlement quantities (proposeDepletion: same product and unit, else the
all_timber pool, capped at basis and volume) or from a share
(proposeDepletionByShare, for lump sums and unmeasured accounts), splits a
price by appraised values (allocateByValue), and gives a tract's share of a
multi-property sale (propertyShareOfSale; sale-level sales fall back to
acres). Tests reproduce the USDA FS-1275 examples ($8,000 depletion, $22,000
allocated basis, $10,500 gain). Children are entity-scoped through
private.user_accessible_timber_account_ids(); documents attach as
timber_account (evidence). Pages: /timber/basis (one card per property with
timber, setup interview in place) and /timber/basis/[id] (basis left by
product with $ per unit, each sale on the tract with proceeds share, selling
costs from timber_costs, proposed or recorded depletion and approximate
taxable gain, Use this / Remove and redo, the ledger with manual
adjustments, Evidence). Timber page header links Timber basis and Timber
sales. Help topic timber-basis.md. Inserts pass organization_id explicitly.

2026-11-09 (TIMBER RECORDS stage 1, migration 0045, LIVE). First of five
timber stages (research and S drive findings in docs/research/2026-11-09/;
next: basis ledger, Sec 194 + cost-share + annual timber tax summary, sale
workflow, cruises/prices/forest events, then the S drive history backfill).
0045: timber_stands gains tpa_planted, site_index_base_age (25|50),
management_goal (timber, wildlife, mixed, aesthetics, conservation; view
timber_stands_geo appends them); stand_activities (activity_type site_prep,
planting, herbicide, precommercial_thin, thinning, harvest, prescribed_burn,
fertilization, firebreak, road_work, boundary_marking, inspection, damage,
cruise, other; status done|planned|skipped; activity_year required,
activity_date optional; plan_key answers a schedule suggestion; details
jsonb validated by lib/standActivities.ts); stand_activity_stands (one
activity across several stands of a property); timber_costs (paid_date,
amount, vendor, tax_category reforestation|operating_expense|
selling_expense|capital_improvement|not_sure, chosen by one plain question;
the app suggests it, a spray within 3 years of planting is reforestation);
save_stand_activity(jsonb) writes activity + stands + costs atomically
(SECURITY INVOKER); documents entity_type stand_activity. All three tables
carry org RLS plus restrictive entity-scope policies (entityScopePolicies
test covers them). lib/timberPlan.ts generates each stand's schedule from
type, planting year (a recorded planting restarts the clock), site index,
and the log: planted pine release spray, first thinning by site class (MSU
ages), burns every 3 to 5 years after thinning (2 to 3 for wildlife),
second thinning, final harvest, replant after a clearcut; natural pine,
hardwood, mixed get a forester walk-through every 10 years; every stand a
yearly walk. Stand page: details show age, TPA, goal, computed last
thin/burn (log beats the legacy columns), then StandTimeline (Coming up
with Already done / Schedule it / Not needed, Record work picker and
ActivityForm with costs, History with per-activity paperwork). /timber:
"Upcoming on your land" card (field work one line each, routine items and
missing planting years grouped) and each stand's next step. Assistant schema
and help topic updated. Migrations now go through the linked Supabase CLI:
npx supabase db push --linked (0001-0044 marked applied by migration repair).

2026-11-09 (OPS ACTIONS, migration 0044, not yet pushed). The write half of the
ops API (turnrow-farm docs/OPS_ACTIONS.md; the read half, /api/ops/brief and
/api/ops/data, came 2026-11-08). An Assignment in Turnrow Farm previews a fix
here, a person confirms it there, and Farm calls apply. Routes:
GET /api/ops/actions, POST /api/ops/actions/preview, POST /api/ops/actions/apply,
on their own bearer token OPS_WRITE_TOKEN (OPS_WRITE_TOKEN_NEXT for rotation;
the read token OPS_TOKEN is refused; unset answers 503), acting on OPS_ORG
through the service role with every query filtered by it. lib/ops/actions.ts
holds seven actions: set_expected_payments (a lease year's unpaid installments
replaced; paid ones and government-share rows kept; stored rows win over the
projection in lib/income.ts, so a December provisional payment plus a July
final payment the next year can be set), set_crop_share_assumptions (the
year's crop entries, as the lease page saves them), set_payment_schedule (1
to 4 yearly payments, percents add to 100), add_land_to_lease and
set_leased_acres (as the lease page's land links), set_lease_dates_tenant (as
the lease form), set_tax_statement_dates (a misread due or delinquent date; a
paid statement is refused). Preview fingerprints the normalized params and
the before-state; apply re-previews (409 stale when it moved), replays a key
already applied, and logs every call in ops_action_log (0044: outcome applied,
stale, refused or failed; unique key among applied rows; admins read it).
No action records a payment received or sends anything. Tested in
lib/ops/actions.test.ts.

2026-09-23 (ABSENTEE-LANDOWNER USABILITY PASS, no schema change). The
navigation model moved to components/layout/nav.ts (one list of
sections with a one-line hint each, DESKTOP_NAV groups, MOBILE_GROUPS,
isActive with the sub-page aliases): the header went from fourteen
flat pills to Map, Home, Land (Properties, Timber, Assets,
Maintenance), Financial (Leases, Income, Property Taxes, Government
Payments), Records (Documents, Farm Data, Import), Ask; a group is a
click-to-open menu (outside click, Escape, and route change close it)
whose pill names the current page inside it. The phone bar is Map,
Home, Properties, Leases, More, where More is a bottom sheet listing
every section plus Settings (nine sections had no phone navigation
before). lib/help.test.ts and scripts/build-help.mjs read the href
literals from nav.ts as well. Home (was Dashboard) opens with ONE
"Needs your attention" card: past-due and upcoming payments (as
before), active leases ending within 90 days or already ended without
auto-renew, tenant insurance missing when a hunting lease requires
it, expired, or expiring within 60 days (one line per tenant on an
active lease), open maintenance issues with the high-severity count,
and taxes in the warn or danger tier; each line links to the fixing
page, red sorts above amber, and an all-clear line shows when nothing
is pending. A brand-new organization (no properties) gets a four-step
setup list (county import, entities, leases, tax statements) instead.
The Properties list no longer carries a Delete button and an entity
picker on every card (both stayed on the property page); the flat
view names the holder as text. The Property Taxes "Not on any
statement" list is grouped by property in collapsible rows with one
Upload statement link each (81 parcels read as 22 rows for Martin
Land). Help: getting-started.md gained "Finding your way around" and
the Home description; taxes.md notes the grouping.

Last updated: 2026-09-08 (LIVE COUNTY IDENTIFIER LOOKUP FOR TAX
MATCHING, REGISTRY IDENTIFIER FIELD MAPPINGS, PER-COUNTY IDENTIFIER
BACKFILL, migration 0042. THE DIAGNOSIS: the 2026 Colbert statement
(account 1234, two PPIN-only lines 2471 and 2661, $510.10, Cottontown,
fixtures/tax-statements/2026-colbert.pdf) saved in production with both
lines unmatched. Not a matcher bug: extraction captured both PPINs
under kind ppin exactly as the 2024 snapshot did, and kind-aware or
kind-agnostic matching would have hit any stored row. The Cottontown
parcels simply had NO identifier but the mirrored parcel number: they
were imported 2026-08-16, five days before attribute retention (0030,
08-21); the "Fetch attributes for parcels imported before retention"
backfill ran the night Colbert's server was down (attributes stayed
null); and the 2024 Colbert statement was reviewed live but never
confirmed, so the learn-once loop never fired (the 2024 fixture test
passes because it TEACHES the PPIN in the test itself). Account 1234
was likewise unregistered until the 2026 confirmation registered it to
Albemarle (the entity matched by name anyway); next year pre-labels.
Verified live: the Colbert KCS layer is up and carries PPIN (double),
PIN (text), PARCEL_NO, PARCELID, acctNum; PPIN = 2471 works, CAST(PPIN
AS VARCHAR) = '2471' returns nothing (the field TYPE decides the
literal). THE FIX, three layers. (1) REGISTRY MAPPINGS:
county_gis_services.identifier_fields jsonb [{field, kind}] (0042,
seeded from the live-verified layers: PPIN+PIN on Colbert, Franklin,
Lawrence; PPIN on Lauderdale; PIN on Madison and Morgan; Limestone
none); lib/gis.ts identifierFieldsOf (cleans any stored list) and
guessIdentifierFields (PPIN, PIN, APN, ALTKEY, FOLIO, KEY, ACCT,
PROP_ID, GEO_ID, SCHED, SBL, BBL, TMK, UPC, parcel field excluded, one
field per kind); /api/gis/layer-info returns guesses.identifiers; the
admin add/edit form has an Identifier fields editor (field select +
kind select rows, prefilled from the guesses); Re-verify on a service
with no mappings reads the layer, proposes the detected mappings in a
confirm dialog, and saves them (declined = note, editable by hand);
the registry list shows the mappings as a chip or an amber "no
identifier fields (re-verify to map PPIN and the like)".
harvestIdentifiers(attrs, {parcelField, identifierFields}) harvests
mapped fields FIRST under their declared kind (attributeValue prints a
numeric PPIN without a decimal tail), then the name heuristics sweep
the rest; the county import, /api/parcels/reharvest, and the backfill
all pass the mappings. (2) THE LIVE LOOKUP TIER (POST
/api/gis/identifier-lookup {county, state, lines:[{key,
identifiers}]}, any signed-in user, maxDuration 60): finds the active
service for the county, requires mappings (reason no_service /
no_mapping otherwise), reads the layer's field types (cached 10 min,
gisServer.layerFieldTypes), then asks the county in batches:
kind-aware first (buildIdentifierWhere: numeric columns take bare
digit-only literals "PPIN IN (2471, 2661)", text columns UPPER(F) IN
(printed, compact, unpadded)), kind-agnostic second over the other
mapped columns, then a capped LIKE retry per value on text columns
(buildIdentifierLikeWhere, interleaved wildcards; numeric columns have
no loose form); each hit returns the county's parcel number, the
harvested identifiers, the trimmed attributes, and OVERLAPS (share of
the county feature's area inside each of the organization's parcels
in that county, parcels_geo under RLS, @turf/intersect + area, 5%
floor). lib/taxMatch.ts matchLineViaCounty (pure, unit tested) then
matches the organization's parcels by normalized parcel number first
(parcelsEqual), spatial overlap >= 50% second; evidence "PPIN 2471
resolved via Colbert County GIS to parcel 11 07 26 0 000 001.001 on
Cottontown" (spatial: "... to county parcel X, 99% inside parcel Y");
several parcels are listed, none chosen; a resolved parcel NOT in the
account is reported as notInAccount; personal property never matches.
The upload review runs it per statement right after the local match
fails (components/taxes/taxLearn.ts countyLookup; a pulsing "asking
the county's GIS..." line; answers cached per session by county +
kind + value; a county with no service is silent, no mapping shows a
note pointing at Settings > Admin > County GIS > Re-verify; a county
server failure leaves the line unmatched with "County GIS lookup
unavailable (...); tried again on the Property Taxes page"); a
county-resolved line confirms with match_source identifier or
spatial, learns the printed numbers (tax_statement) AND the county's
identifiers and attributes (county_import, source_ref the service;
attributes only fill an empty parcel) through confirmLineParcel's new
county arg; "Import this parcel" links to /import/county?service=&
mode=parcel&q=<parcel number>&run=1 (the Neighbors seeding). The
Property Taxes page's Unmatched section runs the same tier once per
line per visit (preselects the resolved parcel in Match to parcel,
shows the evidence, the import offer, or the unavailable note; a
failed county is retried on the next visit). (3) BACKFILL: POST
/api/gis/parcel-attributes gains {county, state} (every parcel in the
county, attributes or not) beside {parcel_ids} and the default
(attributes null), harvests by the mappings, and reports gained_ppin;
Settings > Admin > Parcel identifiers has one "Refresh identifiers
from county records" button per active county; every parcel page's
Identifiers section has "Refresh from county records" (parcel_ids:
[id], re-reads the list). RUN FOR STUART 2026-09-08 under the service
role (the route needs a session): both Cottontown parcels refreshed,
10 identifiers, 2 parcels gained a PPIN (2661 on 001.000, 2471 on
001.001; plus PIN, the compact PARCEL_NO, and account 1234).
MATCHER RULE ADDED: account numbers are WEAK identifiers (matchLine
tries parcel-specific kinds first and lets an account number decide
only when nothing parcel-specific is printed or stored), because
county records carry the account on every parcel of the bill and a
per-line account would otherwise turn every matched line into a
several-candidates tie. MANUAL MATCH: "Also save the printed numbers
to this parcel" checkbox (default on) on the upload review's hand
matches and the Unmatched section (confirmLineParcel learn: false
skips the printed learning); the parcel page's Add identifier (kind +
value, source manual) already existed and is unchanged. FIXTURES:
2026-colbert.pdf + snapshot (the live writer gained
TAX_FIXTURES_ONLY=<stem> so one statement can be added without
re-extracting the others); tests: the 2026 fixture matches BOTH lines
to Cottontown through a mocked county (the real attribute rows of
2026-09-08) against a parcel set with NO PPINs, then directly on the
second run, with the account printed per line still resolving to one
parcel; matchLineViaCounty (by number, spatial, not-in-account, ties,
personal property); mapped harvesting against the real Colbert
record; buildIdentifierWhere/LikeWhere by field type;
guessIdentifierFields and identifierFieldsOf; registry pre-labeling of
recurring account 1234. Help: taxes.md (the county tier, why a first
year may need one confirmation, the checkbox). AI REVIEW FIXES (same
day): a county answer landing after a hand pick, a Create, or an
identifier edit no longer overwrites it (patchLine onlyIf: still
unmatched with the same numbers); Create the parcel clears the county
record and the save passes it only for a county-resolved match;
countyLookup never throws (fetch failures become an error note) and
chunks 40 lines per request so the route's 60-line cap never drops
lines silently; the session cache filters hits by NORMALIZED value
(the route stamps the first printed spelling); the route stops asking
the county after 40 s and keeps account numbers out of the
kind-agnostic and LIKE passes; matchLineViaCounty gives account hits
the same weak tier and equates a county's compact spelling with a
trailing zero sub-parcel to the spaced one (sameParcelNumber, tested;
lib/parcelNumber.ts untouched); matchLine runs four passes (strong
kind-aware, strong kind-agnostic never against a stored account,
account kind-aware, account kind-agnostic); confirmLineParcel dedupes
the county identifiers against what the printed pass just wrote (a
number both printed and returned keeps its statement provenance) and
surfaces the attributes write error; the admin form drops proposed
mappings that name fields the (re-pasted) layer lacks and never saves
one; the backfill's PPIN precheck is chunked with its error checked.)
Earlier, 2026-08-31 (FARM SYNC SCOPES LIVE + NOTHING SILENT, TENANT
DATA DRIFT REVIEW, TAX DOCUMENTS CATEGORY, LEASES BORN ACTIVE.
THE FARM DATA FLOW, one paragraph every future feature follows: the farm
partner API is read ONLY by lib/farmSync.ts syncConnection (cron every 6
hours, the connection's Refresh now button, and connect; the manual POST
now verifies the user then runs under the SERVICE ROLE exactly like the
cron, because a user-role member's session could not even update the
connection row under 0034 RLS); the sync starts EVERY run with the live
GET /handshake and gates the prices/yields fetches on that answer, so a
scope granted or revoked farm-side takes effect on the very next sync
with no reconnect; farm_connections.scopes is a pure DISPLAY CACHE of
that live answer, rewritten with scopes_checked_at right after the
handshake; the sync is the ONLY writer of the cache tables
(farm_field_data, farm_marketing_prices, farm_projected_yields), once
per connection however many leases share it, and EVERY surface (Farm
Data, dashboard, map Crops layer, field pages, every lease's Tenant
Data panel) renders straight from that cache (the panel's per-lease
Refresh button is GONE; the only refresh is the connection's); the only
copies are lease assumptions carrying per-value provenance {kind,
as_of}, AUTO-FILLED and AUTO-REFRESHED from the cache after every sync
(hand-edited values are never touched; see TENANT DATA FLOWS IN
AUTOMATICALLY below). DIAGNOSIS THAT DROVE IT (Martin
Trusts: prices/yields scopes granted after connecting never arrived):
the landowner side was already live-gating; the farm-side handshake
itself reports projected_prices false for that share (verified by
calling /handshake with the decrypted token; the two sibling shares
report true), so the grant never landed on that share's row farm-side.
The fixes make such states VISIBLE: every Supabase write in the sync
goes through must() (a rejected write fails the sync into last_error;
before, all 11 writes discarded their errors and a sync that wrote
nothing reported ok), prices/yields fetch outcomes land in
farm_connections.sync_detail (ok | off | scope_off | error, with rows
and message; scope_off resurrects the dead FarmApiError.isScopeOff and
corrects the chip instead of erroring; other fetch errors show an amber
line, never fail the sync), the card shows scope chips from the
live-refreshed cache with "checked <time>" plus a dev-visible Sync
detail block, the cron retries status='error' connections (only
revoked is skipped; one transient failure used to park a connection
outside the cron forever), and cached prices/yields KEEP RENDERING
after a scope is revoked, labeled by their as-of ("Not shared" is only
the no-data state; lib/tenantData.ts no longer drops cached rows on
scope-off). Fixture test lib/farmSyncScopes.test.ts flips scopes
between runs (grant-later fetches, revoke-later keeps rows, scope-403,
error surfacing) over lib/testUtils/fakeDb.ts, a multi-table in-memory
supabase fake grown from the fakeTenants pattern.
TENANT DATA FLOWS IN AUTOMATICALLY (same day, per Stuart: "I don't
want to have to go into each lease and allow use of projected prices
and yields"; this superseded a drift-review design built hours earlier
- 0040's lease_assumption_drift table, its chips, /leases/updates, and
the accept flow were REMOVED before anyone used them, and migration
0041 drops the table): lib/tenantAutoFill.ts autoFillTenantAssumptions
runs at the end of every sync (failure never fails the sync; explicit
organization_id filter on every query, service-role safe) and, for
every draft/active crop-share ag lease, per term year with tenant rows,
fills and refreshes lease_year_assumptions through the SAME matching
layer as the panel (lib/leaseFarmScope.ts leaseFarmScope, extracted
verbatim from LeaseDetail and shared) and the SAME value semantics as a
Use fill (autoFillYearEntries + tenantFillFor: plantedAcres as
tenant_actual, yieldCell.value as tenant_projected/actual,
priceCell.fillValue in DOLLARS as tenant_projected/final with the price
row's own as_of; normalizeCropEntries in lib/leaseLogic.ts keeps the
saved shape identical to the editor's save). THE ONE SAFETY RULE: a
value with no provenance tag (hand-entered, or hand-edited - editing
clears the tag) is NEVER touched; only empty and tenant-tagged values
fill/refresh, and unchanged values are not rewritten (as_of stays put,
no updated_at churn). Crop LIST ownership: a year whose entries are all
tenant-managed (every value empty or tagged, no shared expenses) gets
missing tenant crops added automatically, including practice-split
irrigated/dryland entries and brand-new lease-years (row inserted);
once the user hand-touches anything in a year, the year's crop list is
theirs and only matched entries keep refreshing. Entries whose tenant
row vanished keep their last values and as-of labels. A new lease picks
its numbers up on the next sync or Refresh now. TRANSPARENCY: the
income page's projection banner now says, when any assumption value
carries a tenant tag, that the figures rest on the tenant's OWN
projected prices and yields, auto-updating each sync, with final prices
called out as settlement numbers; the lease assumptions section carries
a standing note ("your tenant's shared numbers fill these rows and
update automatically... edit any value to take it over by hand") and
every value keeps its source + as-of line. The Tenant Data panel and
its Use buttons remain (the way to take a tenant number back after a
hand edit). Also: /farm-activity now feeds rollups CONFIRMED mappings
only (it was the one surface passing suggested mappings into property
attribution). Tests: leaseFarmScope, tenantAutoFill (pure fill
semantics: empty-year creation with tags, tagged-refresh vs
hand-edit-wins, unchanged-keeps-as-of, hand-touched year freezes the
crop list, practice splits; sync pass: zero-tap row creation,
idempotent then refresh-on-cache-move incl. final flip, hand-edit
preserved, org-filter assertion per read).
TAX DOCUMENTS (migration 0039): documents doc_type gains tax_statement
+ tax_receipt in a new "Property taxes" group (lib/documents.ts, first
taxonomy extension since 0020; check constraint rebuilt; chips/icons/AI
enums follow automatically); the tax batch upload writes its documents
row as tax_statement (was the repo's only hard-coded doc_type "other")
and now CHECKS the insert error (rollback + review status instead of a
silently orphaned PDF); 0039 backfills doc_type on every existing
statement document, links tax_statements.source_document_id where null
(oldest match), and synthesizes titles for pre-0030 rows; documents
deep-link /taxes?year=Y&statement=<id> and TaxStatusClient expands and
scrolls to that statement; deleteStatement no longer removes a storage
object other statements' documents rows still reference (the shared
multi-statement PDF bug). LEASES BORN ACTIVE: LeaseForm's status
default for NEW leases is "active" (manual and AI-extracted; the status
select still offers draft before first save; no existing lease
touched; income already treats draft like active and skips
expired/terminated, unchanged). Help: farms.md (live scope story, one
refresh path), leases.md (active default, drift review), documents.md
(Property taxes group), taxes.md (PDF lands in Documents).)
Earlier, 2026-08-30 night (MAP NAME LABEL TOGGLES + NEIGHBORS
OVERLAY. LABELS: two persisted switches in a new Labels section of the
Layers box (turnrow.map.labels.v1, both default on): "Property names"
(property-labels) and "Field names" covering EVERY sub-property name
label (parcel/field/pasture/wetland/timber/cemetery/road/easement label
layers plus assets-name, assets-child-name, cemeteries-name,
maintenance-name; geometry, markers, and the asset/C/! letters are
untouched). Enforced in MapView's one visibility effect as layer-on AND
label-on (label layer ids were split OUT of the per-layer groups so the
layer toggles no longer re-show labels); opening the print setup now
PREFILLS its per-layer label checkboxes from these two switches
(property from Property names, the rest from Field names, parcel
staying off deliberately as before; print behavior otherwise
unchanged). NEIGHBORS (LandGlide-style overlay on our own registry):
county_gis_services gains nullable extent_xmin/ymin/xmax/ymax
(migration 0038, WGS84) captured by /api/gis/test through
gisServer.fetchLayerExtent (query returnExtentOnly with outSR=4326 so
the county server does the projection; sanity-checked as plausible
lon/lat) and written by BOTH the admin add/verify save and the existing
Re-verify action (a null answer keeps the stored extent; the registry
list shows an amber "no coverage extent (re-verify to enable
Neighbors)" chip until captured). /api/gis/neighbors (POST, any
signed-in user, maxDuration 60): validates a [w,s,e,n] bbox capped at
0.6 degrees a side, picks ACTIVE services whose extent intersects the
viewport (max 3; a Lawrence/Colbert straddle queries both), splits a
1,500-feature budget across them, envelope-queries ONLY the mapped
fields through queryLayerFeatures (pagination, esri fallback,
reprojection guard, junk-acres nulling all inherited), drops
geometry-less rows and raw attributes, caches per service+rounded-bbox
in-process for 5 minutes, uses Promise.allSettled so one slow county
cannot blank the other half of the viewport, and when NO service
covers the view reverse-geocodes the center (lookupCounty) and
console.logs "[neighbors] no registered GIS service covers X County,
ST" so the Vercel logs name what to add. MAP: a Neighbors toggle at
the bottom of the Layers box (turnrow.map.neighbors.v1, default OFF; a
one-time dismissible note on first enable, turnrow.map.neighborsNote.v1,
says the data is public records drawn live and never saved), zoom gate
at 13 with a "Zoom in to see neighbors" hint (plus "not available in
this county yet" / "county server not responding" states), owner-name
labels only past zoom 15 WITH collision on so they always yield to the
org's own overlap-allowed labels, all four neighbors-* layers inserted
before properties-fill so the org's styled layers ALWAYS draw on top,
moveend + 400 ms debounce + AbortController cancellation + a
20%-padded client extent cache so small pans never refetch, and the
user's own parcels removed by parcelKey (lib/parcelNumber.ts). A tap
is the LOWEST rung of the click ladder (org features always win) and
opens components/map/NeighborPanel.tsx: owner as recorded, parcel
number, deeded acres (or computed with "est."), situs, "Public records
via X County, ST GIS, fetched <date>" attribution, and two actions
linking /import/county?service=<id>&mode=parcel|entity&q=<seed>&run=1;
the county import page now reads searchParams and auto-fires the
seeded search ONCE (plain visits unchanged; roles: the overlay is
public data for everyone, the import flow enforces permissions as
built). DATA POSTURE: neighbor parcels are EPHEMERAL, rendered and
never persisted; nothing enters the database except through the
deliberate import flow. The overlay hides while the print setup is
open (the PDF never includes it). Help: new neighbors.md topic (Map
group) and the map.md layers paragraph rewritten for Labels +
Neighbors. Tests: lib/gis.test.ts (serviceExtent null/undefined
handling, bboxesIntersect incl. the county-line straddle and
shared-edge cases).)
Earlier the same day, 2026-08-30 (INCOME ENTITY FILTER FIXED AND MULTI-SELECT:
the old filter touched ONLY the by-property groups (income/page.tsx's
single `continue` line) while the by-type table, chart, government
payments line, and tax rows all rendered ORG-WIDE numbers from
summarizeByYear - lib/income.ts had no property/entity scope at all.
Now allocateToProperties carries per-type splits
(PropertyTotals.expectedByType/receivedByType + hasProjection) and
sumPropertyScope(byProperty, include) rebuilds YearTotals for any
property set (null = everything, asserted to reconcile exactly with
summarizeByYear in lib/income.test.ts); the income page computes
EVERY number within the selection. The entity filter is MULTI-SELECT
everywhere (components/entities/EntityFilterChips.tsx: comma-list
?entity= URLs, one shared localStorage key turnrow.entityFilter.v1
restoring the selection on plain visits, RLS-limited chips for
restricted users) and the same bug class was fixed on gov payments
(headline tiles/lease treatments/share now scoped, GovPaymentsClient)
and the dashboard (which also used a stray "none" literal instead of
NO_ENTITY; tiles now multi-select, other cards deliberately
org-wide as before). COUNTY IMPORT RANKED RESULTS: entity-mode owner
groups now rank by similarity of their best variant to the ENTERED
name (lib/ownerNames.ts rankOwnerClusters, unit-tested;
known-entity-alias groups pin first with their badge), close matches
(score >= CLUSTER_THRESHOLD, capped at 12) render and everything else
folds behind ONE expander ("Show 23 more distant matches for
'THORNTON' (61 parcels, 1,204 acres)"); small sort toggle (Best match
| Most acres) and a Hide-1-parcel-owners chip; the too-common case now
RETURNS the capped result set with the add-another-word guidance as an
amber banner instead of refusing with a 400
(app/api/gis/search entitySearch returns {features, guidance});
within-group variant chips unchanged. TAX CHANGE REPORT (Property
Taxes page, collapsible section; all years' lines were already loaded
client-side): lib/taxChange.ts (unit-tested, 16 tests) matches lines
across years by parcel_id (the (parcel_id, tax_year) unique index
guarantees one line per parcel-year), computes appraised deltas and
percents, per-year effective rates (tax/appraised), and the EXACT
decomposition deltaTax = r0*(v1-v0) + v1*(r1-r0) (valuation effect at
the prior rate + rate effect at the current value, cross term folded
into rates per standard practice, cents folded so parts always sum to
the delta) rendered as plain language ("Up $412.00: $300.00 from
higher appraisal, $112.00 from rates"); FLAGS: assessment ratio
(assessed/appraised) shifts >= 3 points with Alabama class wording
(10% Class III current use <-> 20% Class II; losing current use tells
you to ask the revenue commissioner), exemption codes disappearing
(H1 homestead analog), value spikes past a configurable threshold
(default 15%) as appeal-review candidates, and presence gaps
(missing/new parcels surfaced, never dropped). UI
(components/taxes/TaxChangeReport.tsx): year range + entity
multi-select (seeded from the shared stored selection) + property +
county + threshold scope, summary cards, two div-bar trend charts,
biggest-movers table linking to parcel pages, grouped flags; PDF
export (components/taxes/taxReportPdf.ts, jsPDF in the print system's
style - pine title block, brand lockup via the now-exported
loadLockupPng, page-broken movers table - dynamic import so jsPDF
stays out of the taxes bundle). No migration this release.)
Earlier, 2026-08-29 evening (ROLES WITH ENTITY-SCOPED ACCESS,
migration 0034: roles renamed owner -> admin, member -> user
(is_platform_admin unchanged); admins see everything; users see ONLY
their granted entities' data, enforced by ~39 ADDITIVE RESTRICTIVE RLS
policies (<t>_entity_scope) layered on the untouched org policies:
properties by entity_id, children via hoisted accessible-id array
helpers (private.user_accessible_property_ids() and friends, evaluated
once per statement), leases via lease_lands, timber sales via mapped
stands, tax statements via matched lines OR the statement's entity,
FSA farms via property links, farm rows via field mappings, documents
via links or the primary attachment; NULL-entity properties and
property-less assets/easements/issues are ADMIN-ONLY (an amber
Settings notice lists them); link tables check BOTH sides on write;
parent creation (leases, sales, farms, statements) is admin work by
design; write checks read the new row's own columns (never a
self-select); deliberately org-wide: tenants (INCLUDING their contact
details, per spec), farm_connections reads (writes admin-only),
farm_marketing_prices, county_tax_defaults; storage objects stay
org-scoped (unguessable paths, the documents table is the filtered
index). entity_access join table + invites.entity_ids; accept_invite
copies role and grants; set_member_role (SECURITY DEFINER, never your
own row) is the one role-change path; Settings Members grew role
selects, per-user entity checkboxes, entity grants on invites. The
assistant inherits all of it through the session client and SECURITY
INVOKER assistant_query, zero assistant changes. Tests:
lib/entityScopePolicies.test.ts (mirror: every scoped table has its
restrictive policy) and lib/entityScope.live.test.ts (RLS_TEST=1,
provisions a scratch two-entity org + two real users against the live
project, asserts read isolation per table, the assistant path, and
the write rules, then cleans up). ALSO: map Filter button (reuses the
print selection machinery, extracted to components/map/FilterTree.tsx
- property chips, searchable tri-state item tree - against a
persisted turnrow.map.filter.v1 exclusion set; hidden items leave the
map and labels; amber "N hidden - clear" pill; print keeps its own
session set); grain bins are capacity-first (capacity_bu is the
headline on the panel and page; circle placement and diameter_ft
RETIRED for bins, migration 0035 converts circle-drawn bins to pins
at their centers and RAISEs the count); NEW grain_bin_site asset type
(letter BS, children via parent_asset_id - canLinkToWell generalized
to parentType/parentLabel; site panel/page lead with TOTAL capacity,
bin list, Add bin to this site; on the map the site marker carries
the total in its label and child bin pins render only past zoom 13.5
via assets-child-* layers); header logo hard left (full-bleed banner,
nav takes the freed width; page content stays max-w-5xl so header and
content edges no longer align on wide screens, deliberate); Assets
page grouped by type (Irrigation / Storage / Buildings / Other, counts
+ value and bushel subtotals, sites nest their bins; a single-type
filter collapses flat); easements gain emergency_phone (migration
0036; on every type's form, tap-to-call, RED and prominent for
pipeline/powerline; deed extraction suggests it and offers to save it
to the attached easement). Cosmetic admin gates on New lease / New
timber sale / taxes upload buttons (RLS is the enforcement). Help:
new members.md topic; assets/assets-page/map/easements/settings
updated.)
Earlier, 2026-08-29: (one-step Add: the map's + Add button now
opens ONE unified picker directly (components/map/AddPicker.tsx; the
old Draw / Asset / Pivot intermediate menu and the separate
DrawTypePicker / AssetPlacePicker components are gone): grouped
sections for Land and boundaries, Lines and corridors, Assets (the
Pin / Draw outline / Circle placement sub-step comes AFTER the type;
Underground pipe draws directly, Irrigation pivot goes straight to
the crosshair), and Needs attention, with a type-to-filter box (Enter
picks the first match), a centered 3-column modal on desktop and a
full-height 2-column sheet on phones; every card title fits ON ONE
LINE (whitespace-nowrap, no word breaking; the sizing assumption is
commented in PickerCard), the map layers toggle column widened to
11.5rem with 13px rows so every layer name fits one line (a future
"Government payments" is the yardstick, commented in LayerToggle.tsx),
and lib/geo/drawArea.ts hardened against the null placeholder vertex
a brand-new draw shape renders with (it threw on every polygon draw
start; regression test added). Help topics for map, drawing, assets,
maintenance, easements, and timber updated to the one-step flow. No
migration. Same day, LINE EASEMENTS MADE VISIBLE: MapView's geomOf
returned the polygon key's null for every line easement (easement rows
carry BOTH geometry keys, one null), so a line easement saved fine but
NEVER rendered on the map; it now returns whichever geometry is set,
which flows through rowsToFC to the live map, the print renderer, the
click panel, and editing. The bug hid because every easement before
2026-08-29 was a polygon. And the property page gained the EASEMENTS
section the help topic already promised (easements_geo by property_id:
name linking to /easements/[id], miles for lines / acres for areas,
type label, holder, a benefits-this-property note, RowEditor).)
Earlier, 2026-08-25: harvest completion (the farm software's
partner API now sends harvest_status per field x crop on /production
(the same complete / in_progress / unharvested classification its own
Yields page shows; farm-side addendum deployed 2026-08-25), migration
0033 stores it, and a yield presents as ACTUAL only when the field x
crop is harvest-complete: per-field actual = production / HARVESTED
acres, rollup actuals aggregate ONLY complete fields (weighted by
harvested acres) with "X of Y ac complete" beside a partial-season
figure, in-progress fields show a Harvesting chip plus the tenant's
PROJECTED yield (labeled) everywhere yields display, and the lease
Tenant Data "Use" helper offers an actual only when every mapped field
is complete (partial harvest offers the labeled projected value).
2026-08-22: per-shape area readout while
drawing, Pasture/Grassland relabel, Cemeteries, Maintenance issues
layer (migration 0032); tenant farming entities (migration 0031).
Earlier, 2026-08-21 evening (description matching second pass:
every tract read from the text as well as the AI, a land index for
offline section lookup, parcel fit against stated acres, persisted
evidence with Retry and why, learned property aliases, migration
0029; one canonical parcel number form so tax statements match their
parcels; every extraction reads by storage path so no upload can hit
the 4.5 MB body limit; plot target defaults to the document's own
property with far-target and stated-acres warnings. Earlier the same
day: documents overhaul (pattern titles with inline rename and a
one-time title review, a document page per file with in-place
editing, rescan, replace file with kept versions, and follow-on
actions, a calm one-list Documents page with a group rail) and the
Farm Data summary band by entity and by tenant with drill-in,
migration 0028. 2026-08-20 night: AI-first document intake replacing
the upload pickers, FSA farm numbers editable on the property page with
156EZ farms linking to properties by number and splitting pro rata by
ag field acres, model request size caps; earlier that evening: documents attach to several
properties, Unfiled documents, AI property matching with the owner's
property list, 156EZ multi-farm packets, resumable uploads and scan by
storage path, migrations 0023 to 0026; earlier the same day: document vault with a typed taxonomy, AI
classification and per-type scans, and boundary plotting from deeds
and plats, migration 0020; government payments (FSA farms, base acres,
PLC / ARC-CO projections, income share), migration 0021; the Ask data
assistant on a read-only RLS seam, migration 0022; Help Center with a
"?" drawer, how-to chat, and Contact support)

## DEPLOY CHECKLIST (this release)

00000000000. Run 0042_gis_identifier_fields.sql in Supabase BEFORE this
   deploy goes live (2026-09-08; NOT YET RUN at the time of writing).
   It adds county_gis_services.identifier_fields (jsonb, default [])
   and seeds the mappings for the seven Alabama services from the
   fields verified live that day. Until it runs, the admin registry's
   save and Re-verify fail on the missing column, and the live county
   lookup answers "no identifier fields mapped" for every county (the
   code tolerates a row without the column: identifierFieldsOf reads
   it as empty). AFTER the deploy: Settings > Admin > County GIS >
   Re-verify Colbert (confirms the PPIN + PIN mapping is there; a
   service the seed missed gets the auto-detected proposal), then
   Settings > Admin > Parcel identifiers > "Colbert County, AL" (the
   per-county refresh; Stuart's two Cottontown parcels were already
   refreshed under the service role on 2026-09-08 and carry PPIN 2661
   and 2471), then delete or resolve the saved 2026 Colbert statement
   (it is on file with both lines unmatched, so a re-upload is skipped
   as a duplicate) and upload 2026-colbert.pdf: both lines should
   match Cottontown from the local store, or through the county tier
   on any parcel set that still lacks PPINs.

0000000000. Run 0041_drop_lease_assumption_drift.sql in Supabase
   (2026-08-31; NOT YET RUN at the time of writing; order relative to
   the deploy does not matter - the drift table's readers and writers
   were all removed in the same change, so the table is simply unused
   until dropped). It drops 0040's lease_assumption_drift; the design
   changed the same day it shipped (tenant data now flows into lease
   assumptions automatically instead of waiting for per-value
   acceptance). 0040's farm_connections columns stay. AFTER the deploy
   press Refresh now on a connection and open a crop-share lease: its
   assumption rows fill themselves from the tenant data (source + as-of
   under each value), hand-edit one value and Refresh again to see the
   edit survive, and check the Income page banner now explains the
   figures rest on the tenant's projections.

000000000. Run 0039_tax_documents.sql, then 0040_farm_sync_drift.sql in
   Supabase, IN THAT ORDER, BEFORE the deploy goes live (BOTH RUN
   2026-08-31 per Stuart).
   * 0039 (tax documents): rebuilds the documents doc_type check with
     tax_statement/tax_receipt and backfills every existing statement
     document into the new Property taxes group (doc_type, missing
     source_document_id links, titles for pre-0030 rows). A deploy
     without it breaks the tax upload's documents insert (23514) and
     the taxonomy stays absent from the rail.
   * 0040 (farm sync state): farm_connections.scopes_checked_at and
     sync_detail. A deploy without it BREAKS EVERY SYNC (the sync
     writes the new columns through must() and now fails loudly). The
     lease_assumption_drift table 0040 also created is unused and
     dropped by 0041 (design superseded the same day).
   AFTER the deploy: press Refresh now on each connection (or wait for
   the cron). MARTIN TRUSTS SPECIFICALLY: the landowner side was not
   the blocker; the farm-side share row still reports projected_prices
   and projected_yields FALSE (verified live against /handshake on
   2026-08-31). Open the FARM software's share settings, flip the two
   scopes on the Martin Trusts share, reload to confirm they stuck,
   then Refresh now here; prices and yields arrive in that one sync.
   Then test: flip a scope off farm-side and watch the chip go gray
   with a fresh "checked" time on the next sync while cached numbers
   stay visible with their as-of; edit a tenant projected price
   farm-side, Refresh, and watch the right lease's assumption row
   update itself (source + as-of line under the value); confirm a tax
   statement upload files its PDF under Documents > Property taxes and
   links back to the statement; create a lease and see it born Active.

00000000. Run 0038_gis_service_extents.sql in Supabase BEFORE this
   deploy goes live (2026-08-30; NOT YET RUN at the time of writing):
   adds nullable extent_xmin/ymin/xmax/ymax to county_gis_services
   (additive, re-runnable, no RLS change). A deploy without it BREAKS
   the admin add/verify save and Re-verify (they write the new
   columns), and the Neighbors overlay reads them (it degrades to
   "not available in this county yet" everywhere, never errors).
   AFTER the deploy: open Settings > Admin > County GIS services and
   press Re-verify on EVERY service to capture its coverage extent
   (the amber "no coverage extent" chip disappears as each lands);
   Neighbors skips any service without one. Then test: toggle the two
   label switches both ways and reload (they persist per browser);
   enable Neighbors over home ground and confirm your own parcels are
   not doubled; pan along the Lawrence/Colbert line for both services
   in one viewport; tap a neighbor parcel and run both actions; zoom
   out past the gate for the "Zoom in to see neighbors" message.

0000000. Run 0034_roles_entity_access.sql, then 0035_grain_bin_sites.sql,
   then 0036_easement_emergency_phone.sql in Supabase, IN THAT ORDER,
   BEFORE this deploy goes live (ALL THREE RUN 2026-08-29; 0034's
   first cut hit "operator does not exist: uuid = uuid[]" - ANY over a
   bare scalar subselect parses as the SUBQUERY form; the shipped v2
   casts every hoisted subselect ::uuid[] and is fully re-runnable).
   THEN run 0037_entity_scope_read_after_write.sql (2026-08-29, NOT
   YET RUN at the time of writing): PostgREST INSERT..RETURNING checks
   the new row against USING, and 0034's documents/tax_statements
   USING needed the row's OWN columns (a same-statement self-select
   sees nothing), or a user-role member's own document upload is
   rejected. Found by the live isolation test. Without 0037 nothing
   admin-facing breaks; user-role uploads and entity-matched statement
   inserts fail until it runs.
   * 0034 (roles + entity scoping): AFTER IT RUNS, every existing
     'member' account is a 'user' with NO entity grants and their app
     is EMPTY until an admin grants entities in Settings > Members or
     promotes them to admin. 'owner' accounts become 'admin' and are
     unaffected (Stuart's account was 'owner'). A deploy without 0034
     breaks Settings (entity_access queries) and the invite form
     (entity_ids column).
   * 0035 (bin sites + capacity-first bins): watch the SQL editor
     NOTICE line "Converted N circle-drawn grain bin(s) to pins" and
     note the count. A deploy without it breaks saving grain_bin_site
     assets (check constraint).
   * 0036 (easement emergency_phone): the map and easement pages read
     the column through easements_geo; a deploy without it breaks the
     easements panel.
   * After 0034, optionally run the live isolation test once from a
     dev machine: RLS_TEST=1 npx vitest run lib/entityScope.live.test.ts
     (needs SUPABASE_SERVICE_ROLE_KEY in .env.local; it provisions and
     deletes its own scratch org).

000000. Run 0033_harvest_status.sql in Supabase BEFORE this deploy goes
   live (2026-08-25; NOT YET RUN at the time of writing): adds
   farm_field_data.harvest_status ('complete' | 'in_progress' |
   'unharvested', nullable). The sync writes it on its next run and
   FAILS without the column; every yield display falls back to the old
   harvested-acres inference while the column is null. The farm-side
   partner API addendum (harvest_status on /production, grain-tracker)
   deployed 2026-08-25 and must be live FIRST (it is additive; this
   side degrades gracefully without it, but the fix is inert until
   statuses arrive). After the deploy press Refresh now on the
   connection (or wait for the 6-hour cron) so statuses sync; then
   during an in-progress harvest, complete fields show true actuals,
   in-progress fields show Harvesting + PROJECTED, and rollups no
   longer sag.

00000. Run 0032_cemeteries_maintenance.sql in Supabase BEFORE this deploy
   goes live (2026-08-22; NOT YET RUN at the time of writing): the
   cemeteries and maintenance_issues tables with their _geo views,
   set_geometry extended with 'cemetery' and 'maintenance_issue', and
   the documents entity_type check gaining both. The map loads both
   views on every open and the new Maintenance page reads the table;
   a deploy without it breaks the map. No data migration: the
   "Pasture/Grassland" rename is display only.

0000. Run 0031_farm_entities.sql in Supabase BEFORE this deploy goes
   live (2026-08-22; NOT YET RUN at the time of writing): tenant
   farming entities from the farm API (farm_connections.entities,
   remote_entity_id/name on field_mappings, farm_field_data,
   farm_projected_yields, and farm_marketing_prices with a new
   (connection, year, crop, coalesce(entity,'')) unique index replacing
   the old three-column unique, and the optional
   tenants.farm_connection_id / farm_entity_id / farm_entity_name
   link). The sync writes these columns on its next run and fails
   without them; everything renders nothing new until the farmer's
   software sends entities. After the deploy press Refresh now on a
   connection (or wait for the 6-hour cron) to pull entities.

000. Run 0030_tax_statement_lines.sql in Supabase BEFORE this deploy goes
   live (2026-08-21, night; NOT YET RUN at the time of writing). It
   rebuilds property taxes: tax_statements becomes the header (account
   number and kind, taxpayer as printed, C/O, entity, source document,
   line_total, reconciled), tax_statement_lines holds every parcel block
   with its identifiers, parcel_identifiers is the universal identifier
   store (backfilled from every parcel number, kept in step by trigger),
   parcels gain raw county attributes, entity_accounts registers
   account numbers to entities, and every existing statement migrates
   to a single-line statement with its payments untouched (the old
   parcel_id / parcel_number_printed / owner_name_printed /
   assessed_value header columns are DROPPED). The Property Taxes
   pages, income, dashboard, parcel pages, and the Ask taxes tool read
   the new shape and fail without it. After the deploy: Settings >
   Admin > Parcel identifiers > "Fetch attributes for parcels imported
   before retention" (pulls PPINs and the rest from the county layers
   for existing parcels), then upload the 2024 statements.

0. Migrations for this release, in order, BEFORE the deploy goes
   live: 0028_document_pages.sql (RUN 2026-08-21: documents.notes /
   title_reviewed / extraction_history / updated_at,
   document_properties.evidence, document_versions with org RLS, and
   every empty title set to the cleaned file name; /documents/[id] and
   /documents/titles read these) and 0029_land_index_aliases.sql (NOT
   YET RUN at the time of writing: land_sections, built by POST
   /api/land-index and read by the intake's spatial tier;
   property_aliases, the historical tract names deeds use; the
   boundary_bbox RPC. Without it those queries fail quietly and
   matching falls back to the live BLM path). After the deploy, open
   /documents/titles once to review the backfilled titles, and upload
   one document so the land index builds.

1. Run migrations 0020_document_vault.sql, 0021_gov_payments.sql,
   0022_assistant.sql, 0023_document_properties.sql,
   0024_unfiled_documents.sql, 0025_storage_limits.sql, and
   0026_storage_bucket_unlimited.sql, and
   0027_match_boundaries.sql (the match_boundaries overlap RPC behind the
   intake's spatial matching; SECURITY INVOKER, RLS applies) in Supabase, in that order, BEFORE
   the deploy goes live (the Documents page reads documents.doc_type and
   the government payments pages read the fsa_* tables; a deploy without
   the migrations breaks those pages). All seven were run on 2026-08-20.
   STORAGE LIMIT LESSON (2026-08-20): the documents bucket now carries
   NO file_size_limit (0026 cleared the 200 MB cap 0025 had set, since a
   bucket cap always wins over the project-wide limit). The project-wide
   limit lives in the dashboard under Storage > Settings > Upload file
   size limit (Pro plan); saving it once left Storage still enforcing
   the 50 MB Free default (probed: 52,428,800 bytes accepted, one byte
   more returned 413) until the value was re-saved. When an upload says
   "Maximum size exceeded", probe the real limit with a tus creation
   request (POST /storage/v1/upload/resumable with Upload-Length) rather
   than trusting the dashboard.
2. Set the new Vercel env vars: NASS_API_KEY (USDA Quick Stats),
   RESEND_API_KEY, SUPPORT_EMAIL, and optionally SUPPORT_FROM. Contact
   support returns a clear 503 until the Resend vars exist; NASS price
   refresh returns 503 until NASS_API_KEY exists; everything else
   works without them.
3. `npm run help:build` runs automatically as the prebuild step and
   compiles docs/help into lib/helpContent.generated.ts (that generated
   file is ALSO committed, so a build that skips prebuild still has
   help content). The build FAILS if a nav route has no help topic or
   any topic contains an em dash.
4. Confirm the Vercel deploy is green, then test.

## What this product is

Turnrow Landowner is commercial software for rural landowners (farmland first,
timberland and ranchland too) who lease their property out rather than farm it
themselves. Landowners see their property on a satellite map, track boundaries
and acreage, and in later phases manage leases, taxes, assets, and tenant farm
data. Multi-tenant from day one: every landowner account is an "organization"
and Postgres row level security guarantees each org sees only its own data.

## Stack

- Next.js 16 (App Router) + TypeScript + Tailwind CSS 4
- Supabase: Postgres (PostGIS enabled), auth, file storage, via @supabase/ssr
- Vercel hosting, deployed from the main branch of GitHub repo
  sthornton29/turnrow-landowner
- Mapbox GL JS 3 (satellite-streets-v12 style) + @mapbox/mapbox-gl-draw
- File parsing: shpjs (zipped shapefiles), @tmcw/togeojson (KML), jszip (KMZ)
- Anthropic API (claude-sonnet-4-6) for AI document extraction and
  classification (/api/extract), the Ask data assistant
  (/api/data-assistant, streaming tool loop), and the help chat
  (/api/support-chat, streaming, no tools)
- Resend (plain fetch to api.resend.com, no SDK) for Contact support
  emails; BLM PLSS CadNSDI ArcGIS REST (gis.blm.gov) for section
  polygons, queried through the same server-side ArcGIS utilities as
  the county import (lib/gisServer.ts, now URL-generic with spatial
  query, timeout, and label options); USDA NASS Quick Stats and the FSA
  ARC-CO benchmark workbook for government payment inputs
- Help content pipeline: docs/help/*.md (front matter title, route,
  group, order, updated, keywords) compiled by scripts/build-help.mjs
  (`npm run help:build`, wired as `prebuild`) into
  lib/helpContent.generated.ts, a committed generated module (no
  runtime fetch), plus docs/help/_digest.md for the help chat prompt
- Mobile-first responsive PWA (manifest + icons wired; no service worker yet)
- @turf/area for geodesic pre-import acre estimates in the GIS proxy;
  @turf/intersect, difference, union, buffer, simplify for Timber Scan
  clipping and the split tools; geotiff + proj4 for CDL raster decode
  and EPSG:5070 <-> 4326 reprojection
- xlsx (SheetJS) for reading Excel/CSV logger settlement exports
  server-side in /api/extract
- Vitest (dev only) for unit tests: npm test runs every *.test.ts under
  lib/ (owner names, spatial reference, property matching, GIS where
  clauses, lease land matching, timber scan raster pipeline, price
  expressions, RMA parsing, lease pricing, crop matching, tenant data
  aggregation, harvest completion (rollup actuals over complete fields
  only with completeAcres/cropAcres, tenant-data all-complete gating,
  the sync round trip of harvest_status, the pre-status legacy
  fallback), lease logic, income projections, pivot geometry,
  easement catalog (every type styled and categorized, legend
  presence, legacy-row migration), circle footprints (area, rim-drag
  round trip, details round trip, diameter sync, sq ft vs acres
  formatting), timber settlement spreadsheet collapse + MBF/Doyle
  handling, timber allocation math, document taxonomy completeness,
  metes-and-bounds traverse (DMS parsing, units, curves, closure and
  compass-rule force close, georeferencing), PLSS aliquot subdivision
  (parsing, quarter/half UV math, section cutting, exceptions), PLSS
  where builder and cache keys, plot preview helpers, NASS Quick Stats
  parsing and seed cotton blend, FSA benchmark workbook discovery and
  parsing, program config resolution, PLC and ARC-CO engines with
  worked examples, government payment projection and allocation,
  income government line, the multi-entity income recompute
  (per-type property splits, sumPropertyScope reconciling exactly
  with summarizeByYear, entity scopes summing back to the whole), the
  tax change analysis (decomposition incl. rate-only and value-only
  fixture years summing to the cent, Alabama ratio-shift wording both
  directions, exemption disappearance, spike thresholds, presence
  flags, property/county scoping), owner-cluster ranking (pinning,
  cutoff, best-variant scoring), assistant SQL guard mirror, assistant tool
  schemas, help route matching and search and nav coverage, the
  entity-scope policy mirror of migration 0034, the farm sync
  scope-flip fixture (grant-later fetches, revoke-later keeps cached
  rows, scope-403 correction, write-error surfacing, over the
  lib/testUtils/fakeDb.ts multi-table in-memory supabase fake), the
  lease-to-cache matching layer (leaseFarmScope), and the tenant data
  auto-fill (pure fill semantics incl. hand-edit-wins and the
  hand-touched-year crop-list freeze, plus the whole-org sync pass:
  zero-tap row creation, idempotence, refresh on cache movement,
  explicit org filter per read)); plus the RLS_TEST=1
  gated live isolation suite (lib/entityScope.live.test.ts, the
  repo's first database-touching test, taxFixtures.live pattern:
  provisions and removes its own scratch org)

## Environment variables (local .env.local and Vercel)

- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY
- NEXT_PUBLIC_MAPBOX_TOKEN
- ANTHROPIC_API_KEY (server-side only, no NEXT_PUBLIC_ prefix; used by
  /api/extract for AI document extraction and classification, by
  /api/data-assistant for the Ask assistant, and by /api/support-chat
  for the help chat, all claude-sonnet-4-6)
- NASS_API_KEY (government payments; free key from
  quickstats.nass.usda.gov; /api/gov/nass-monthly-prices returns 503
  without it)
- RESEND_API_KEY, SUPPORT_EMAIL (the address support messages go to),
  SUPPORT_FROM (optional; a Resend-verified sender, defaults to
  "Turnrow Landowner <support@turnrow.farm>"); /api/support-contact
  returns a clear 503 while RESEND_API_KEY or SUPPORT_EMAIL is unset
- FARM_API_BASE_URL (Phase 6; base URL of the farm software's partner API,
  e.g. https://<farm-domain>/api/partner/v1, no trailing slash)
- FARM_API_ENCRYPTION_KEY (Phase 6; 64 hex chars, AES-256-GCM key that
  encrypts farm API tokens at rest in farm_connections)
- CRON_SECRET (Phase 6; shared secret Vercel sends when invoking the
  /api/farm/sync cron; the route rejects anything else)
- SUPABASE_SERVICE_ROLE_KEY (Phase 6; used ONLY by the cron sync, which
  runs with no signed-in user and scopes every query itself, and by the
  GLOBAL public-data cache writers: RMA prices, the PLSS section cache,
  the FSA benchmark cache. NEVER in the assistant path.)

## Database schema (migrations 0001_phase1_schema.sql, 0002_phase2_timber_roads_assets.sql)

All geometry columns are geometry(MultiPolygon, 4326). Acres are computed by
Postgres in a stored generated column: st_area(boundary::geography) /
4046.8564224, so acreage can never drift from the shape. Every table carries
organization_id and is protected by RLS ("organization_id =
private.user_org_id()").

Tables:

- organizations: id, name
- profiles: id (= auth.users id), organization_id (nullable until invited
  user joins), role (owner | member), full_name, email. Auto-created by a
  trigger on auth.users insert. Users may only update their own full_name
  directly (column-level grant); org/role changes go through functions.
- invites: organization_id, email, role, accepted_at. Unique per (org, email).
- properties: name, county, state, notes, boundary, acres (generated),
  unique (id, organization_id) as a composite-FK target. Migration 0010
  adds fsa_numbers text[] (optional FSA farm numbers, several per
  property; edited on the property page through the FSA FARM NUMBERS
  card (components/properties/FsaNumbersCard.tsx: chips with add and
  remove, saved immediately) and comma-separated in the map panel /
  RowEditor via the shared EditField "list" flag; shown as chips in
  the list line and the click panel). These numbers are the key that
  lets a scanned FSA-156EZ land its farms on the right land (see
  lib/gov/fsaImport.ts below).
- parcels: property_id, parcel_number, county, notes, boundary, acres.
  Composite FK (property_id, organization_id) -> properties (id,
  organization_id) makes cross-tenant references impossible.
- fields: property_id, name, notes, boundary, acres. Same composite FK.
  ALWAYS LABELED "Ag Fields" in UI text (nav, layers, dialogs, lists,
  tiles); tables, columns, and code identifiers stay `fields`.
  Migration 0014 adds irrigated_acres: DERIVED in PostGIS as the field
  boundary intersected with the UNION of active irrigation coverage
  polygons (pivot plantable shapes + laterals; union means overlapping
  pivots count once), recomputed by row triggers on irrigation asset
  geometry changes (org-wide) and field boundary changes (that field),
  never on read; dryland = acres - irrigated, computed in the app.
  lib/geo/irrigation.ts mirrors the same rule for unit tests (fully
  inside, partial overlap, overlapping pivots counted once). Shown on
  the ag field summary page, map click panel, property rollup, and a
  dashboard Irrigated acres tile.
- pastures (migration 0014): a land type mirroring fields (property_id
  required, name, notes, MultiPolygon boundary, generated acres, RLS,
  composite FK, pastures_geo view, set_geometry + documents entity_type
  gain 'pasture'). Present but not emphasized: appears in the boundary
  save dialog, imports, map layer (warm tan #d2b48c + labels + legend
  toggle), property detail section, dashboard acres tile, and a
  /pastures/[id] summary page. FUTURE AREA: no grazing management
  features yet (deliberate).
- easements (migration 0019; born as utility_easements in 0016 as
  lines, polygons in 0017, renamed and expanded in 0019 with data
  kept): every recorded right someone else holds over the land, or
  that the owner holds over a neighbor. ALWAYS labeled "easement" in
  UI text (never "utility easement"; a pipeline easement is the
  company's corridor, never the farm's own underground irrigation
  pipe asset). Columns: organization_id, property_id NULLABLE
  (easements cross property lines; property deletion DETACHES via set
  null), name, easement_type check over 14 types in five style
  categories (lib/easements.ts is the single source of truth, unit
  tested against the SQL list): utility = powerline, pipeline,
  waterline_sewer, telecom_fiber; access/transport = access_row
  (private ingress/egress), public_road_row, railroad; water =
  drainage, flowage (TVA/Corps reservoir flooding rights); conservation
  (land trust or NRCS WRE/ALE style, often large polygons); neutral =
  cemetery_access, construction_temp, solar_wind, other.
  relationship = burdens_this_property (default; migrated rows got it)
  | benefits_this_property (an access easement the owner HOLDS over a
  neighbor; geometry outside the owner's boundary is expected).
  holder, recorded_ref, expiration_date (null = permanent/indefinite;
  temporary construction and term easements set it), width_ft
  (informational on LINE easements, never auto-buffered; draw the
  polygon for the strip), elevation_ft (flowage contour), program and
  restrictions (conservation holder/program detail and restrictions
  notes), emergency_phone (migration 0036; on EVERY type's form,
  rendered as a tel: link - a prominent RED block on the map panel and
  easement page for pipeline and powerline
  (easementShowsEmergencyPhoneProminently in lib/easements.ts), a calm
  row for other types; the deed extraction schema carries
  emergency_phone so a scanned easement deed that prints the
  operator's one-call number suggests it, and confirming a scan on a
  document attached to an easement offers to save it there -
  confirm-first, the FSA-farms precedent), notes. GEOMETRY IS LINE OR POLYGON PER EASEMENT: boundary
  MultiPolygon with the generated acres column, OR geom
  MultiLineString with generated length_feet/miles (the roads
  formula), with a check that both are never set; set_geometry's
  'easement' branch takes either GeoJSON (polygons win when present,
  the other column is nulled) and returns acres or miles. easements_geo
  exposes boundary_geojson and geom_geojson; the app reads whichever
  is set. documents entity_type 'utility_easement' rows were rewritten
  to 'easement' (storage paths already written under
  <org>/utility_easement/ stay valid; storage RLS keys on the org
  segment). SEVERED MINERAL RIGHTS ARE NOT AN EASEMENT and are
  deliberately absent: a future "encumbrances" area will hold mineral
  severances, liens, and the like. Map styling is BY CATEGORY, not per
  type (14 colors would be noise), built once in
  components/map/easementLayers.ts and shared by the live map and the
  print renderer: utility keeps the pre-0019 red/orange treatments
  (powerline red long-dash, pipeline safety-orange dot-dash, waterline
  and telecom fine dots); access/transport brown #92400e / tan #b45309
  with distinct dashes and railroad a tie pattern (a second wide
  short-dash line over the rail line); water blue #2563eb dashed, with
  flowage polygons a stronger translucent fill; conservation
  magenta-violet #a21caf as a canvas HATCH over a faint fill (checked
  against mixed-timber deep violet #7c3aed: a hue step apart AND hatch
  vs solid, so they never read the same); cemetery/construction/solar/
  other gray variants. Line easements draw wider than polygon outlines
  and carry a wide invisible hit layer. The live legend and the PDF
  legend list only categories present in view (plus a Railroad row
  when one exists); the click panel, /easements/[id], and RowEditor
  show the exact type and every field (length for lines, acres for
  polygons). Drawn via the pick-first flow (Add > Easement > Line or
  Area) with the save form already set to Easement: type
  select, relationship toggle with a "drawn outside your boundary is
  expected" hint for benefits, holder, recorded ref, expiration, width
  (lines only), flowage elevation (flowage only), program and
  restrictions (conservation only), notes, property optional.
- wetlands (migration 0015): same pattern as pastures, for OPEN
  wetlands only (marsh, sloughs, duck holes, WRP/easement ground;
  labels and dialog help text say so). Forested bottomland remains a
  timber stand (hardwood with the wetland note); no timber behavior
  changed. Map color muted steel blue #6487a8 (checked distinct from
  kelly, every crop color, the timber palette including planted pine
  teal #0f766e and other-gray #6b7280, pivot light blue, pasture tan,
  entity outlines). Appears everywhere pastures do plus
  /wetlands/[id]. FUTURE AREA: no wetland program management features
  yet (deliberate).
- pollinator_habitats (migration 0043): the wetlands pattern (polygon
  only, acres generated, *_geo view, set_geometry, restrictive entity
  scope policy, documents attach) plus program, year_established, and
  seed_mix columns for the CRP CP-42 / EQIP / monarch waystation case.
  Map color coneflower rose #d4699c (the only pink on the map).
  Photos are the point of the record: the map panel and
  /pollinator-habitats/[id] both carry the asset pages' quick "Add
  photos" path (camera capture on phones, stored typed other, no AI
  reading), and the page leads with the gallery. Appears everywhere
  wetlands do (layers, add picker, filter, print, import, property
  page section and delete summary, dashboard acres tile, documents
  index and retype, assistant schema and land_summary).
- documents: generic attachments via entity_type + entity_id
  (entity_type check now covers property, parcel, field, timber_stand,
  road, asset; Phase 3+ adds lease, timber_sale, tax_statement). Files live
  in the private "documents" storage bucket under
  <organization_id>/<entity_type>/..., with storage RLS keyed on the first
  path segment. Asset PHOTOS are simply documents with image content
  types; the UI shows images as a gallery and other files as a list.
  EVERY EXTRACTION GOES BY STORAGE PATH (2026-08-21 fix for "Unexpected
  token 'R', Request En..." on a tax statement upload, which was
  Vercel's 4.5 MB body limit answering with an HTML 413):
  components/documents/classify.ts extractFile(supabase, { orgId,
  file, kind }) uploads to <org>/intake/<uuid>-<name> (resumable over
  6 MB) and posts only storage_path / file_name / content_type /
  kind; extractStored does the same for a file already in the bucket;
  classifyStored wraps it for the re-type screen. Non-JSON platform
  replies (413, 504) become plain messages. Callers: TaxUploadClient
  (keeps the uploaded object as the statement's attachment instead of
  uploading twice), RentUpload and SettlementUpload (remove the temp
  object after reading), PlotClient and RetypeClient (read the saved
  document by its own path; no download and re-post). No client posts
  a file body to /api/extract any more.
  PARCEL NUMBER CANONICAL FORM (2026-08-21, lib/parcelNumber.ts, unit
  tested): one equivalence shared by the tax statement matcher
  (lib/tax.ts normalizeParcelNumber), the document matcher
  (parcelKey), lease land, and the county import. Segments split on
  any punctuation or space; TRAILING ZERO-ONLY SEGMENTS are dropped
  (".000" and the "-0" sub-parcel suffix Alabama tax statements print
  carry no identity), so "07-09-31-0-000-003.000-0" on a 2025 statement
  equals the stored "07 09 31 0 000 003.000"; a non-zero suffix
  (003.001) stays distinct. parcelKey keeps leading zeros so a
  run-together printing still matches; canonicalParcel drops them for
  unpadded shorthand. Unmatched statements relink from the Taxes
  page's "Match to parcel" select.
  DESCRIPTION MATCHING, SECOND PASS (2026-08-21, migration 0029; the
  fix for a Lawrence County deed that the intake failed to place):
  lib/spatialEvidence.ts is the ONE spatial tier, shared by /api/extract
  (inside the intake pass) and POST /api/spatial-match (the confirm
  screen's Retry and the document page's "Check the description again";
  no model call). collectReferences merges EVERY reference: the AI's
  plss_reference and the new plss_references array, the mb_anchor, and
  a deterministic regex pass over the verbatim legal description
  (lib/legalRefs.ts extractPlssReferences, statedAcresOf,
  countyStateOf; unit tested, including "Sections 29 and 32, T4S R7W"),
  deduped by section/T/R, up to 6 tracts, county and state defaulted
  from the description text or the hints. Each tract resolves through
  resolvePlssReference (12 s each); a section already in the caller's
  LAND INDEX skips the live county lookup (knownSection). The tracts
  are unioned into one MultiPolygon for match_boundaries. The evidence
  carries reason (no_reference | county_mismatch | lookup_failed |
  overlap_failed | null), whole_section, stated_acres, references,
  tract_count, and is PERSISTED in documents.extracted (spatial,
  plss_references, stated_acres) so the document page shows it.
  PARCEL FIT (lib/documentMatch.ts spatialSuggestions, tested in
  documentMatchFit.test.ts): a whole-section tract with a stated
  acreage whose one parcel inside the section (>= 90% within) sits
  within PARCEL_FIT_TOLERANCE 15% of it is THAT parcel: score 85,
  reason "parcel 07 09 31 0 000 003.000 (118.1 acres) on Shop Area fits
  the 120 acres described in Sec 31, T4S R7W, Huntsville PM", parcelId
  on the suggestion, offered as the specific record. Otherwise a whole
  section is a search window: only the largest share is strong (80)
  and pre-checked; the neighbors in the section are listed at 60
  unchecked. Quarter-chain tracts keep pre-checking every overlap.
  LAND INDEX (POST /api/land-index, called fire-and-forget when the
  intake opens): for every property whose boundary or parcels changed
  since it was indexed, fetch the BLM sections in its bbox
  (boundary_bbox RPC, section layer by envelope), cache them in
  plss_cache (service role), intersect each with match_boundaries on
  the session client, and store land_sections rows (entity_type
  property | parcel, section_key, T/R/section/meridian, overlap acres,
  pct of section, pct of boundary). Idempotent; 100 s budget; failures
  reported per property. PROPERTY ALIASES (property_aliases): fed to
  the AI context ("also called ..."), matched by verifyMatches on a
  name claim or with no claim at all (an alias on the page scores 55),
  learned one tap at a time from the SavedPanel ("Remember 'View
  Celeste' means Shop Area", from property_hints.place_names, generic
  words skipped) and managed on the property page ("Also called").
  Verified by hand on the DLM deed: the text-only path places it on
  Shop Area, parcel 07-09-31-0-000-003.000, in 1.5 s.
  SPATIAL PROPERTY MATCHING (migration 0027): the intake tool also
  returns a structured plss_reference (county, state, meridian hint,
  township number + N/S, range number + E/W, section, aliquot text,
  exceptions) and an mb_anchor for metes and bounds. After the AI pass
  the route resolves it server-side through lib/plssResolve.ts (the
  same engine as the plot screen: meridian pinned from the deed's
  county via lib/plssMeridians, BLM CadNSDI section layer with the
  plss_cache, aliquot subdivision or the whole section when the text is
  not an aliquot, and the TIGERweb county gate; a county mismatch
  returns no polygon with the note "resolved to X County, the deed says
  Y"; time-boxed to about 12 s; never throws) and intersects the
  described polygon with the caller's boundaries through the
  match_boundaries RPC on the SESSION client (overlap acres, percent of
  the described area, percent of the boundary; RLS applies). Failures
  attach notes only and the name/number signals stand. Scoring
  (lib/documentMatch.ts spatialSuggestions, unit tested in
  documentMatchSpatial.test.ts): an overlap is shown ONLY when the
  intersection actually computed; >= 50% of the described area scores
  80, 5% to 50% scores 60, parcels map to their property without double
  counting; the why line reads "describes land in Sec 12, T4S R8W,
  Huntsville PM, overlapping River Place (94% of described area)".
  verifyMatches now returns preselect + conflict: every overlapping
  property (>= 5%) is pre-checked alongside confident signals, but when
  a parcel/FSA number names one property and the description overlaps
  only another, both are listed with their evidence and NOTHING is
  pre-checked (conflict). The confirm screen shows an "Evidence from
  the description" block (reference label, county check result,
  described acres, each overlap line, a small static map chip of the
  described tract when the URL fits) in green, amber on conflict, red
  when the county gate failed.
  LARGE DOCUMENTS AND 156EZ PACKETS (migrations 0025 + 0026): the
  documents bucket has no size cap of its own (the dashboard's
  project-wide Storage limit is the single control, see the deploy
  checklist); uploads over 6 MB use Supabase's RESUMABLE protocol
  (tus-js-client, exactly 6 MB chunks, retries, resume of an
  interrupted upload; uploadToStorage in components/documents/
  classify.ts) and smaller files the plain upload; a storage-limit
  failure shows a fix-it message and files over 30 MB get a
  non-blocking heads-up. SCANS GO BY STORAGE PATH: ScanDocumentButton
  posts only storage_path/file_name/content_type and /api/extract
  downloads the file itself under the caller's session (RLS applies),
  so a 60 MB packet never passes through Vercel's 4.5 MB request body
  limit; the route allows 300 s (maxDuration) for long packets.
  /api/extract accepts PDFs up to 100 MB and splits long ones with
  pdf-lib (app/api/extract/pdfChunks.ts): classification and intake
  read the first 20 pages, single-record scans the first 90
  (pages_scanned/total_pages recorded and an unsure note when
  truncated), and FSA-156EZ reads EVERY 90-page chunk (two at a time)
  and merges farms by farm number (mergeFsaExtractions in
  lib/gov/fsaImport.ts, unit tested). MODEL REQUEST SIZE CAP: the
  Anthropic API rejects requests over 32 MB AFTER base64 (x1.33), so
  every PDF slice sent to the model stays under MODEL_PDF_MAX_BYTES =
  18 MB raw: firstPages halves its page count until the slice fits
  (a scanned packet runs several MB per page) and splitPdf re-splits
  oversized chunks; a 413 from the API reads as a plain "too large in
  one piece, split the PDF or enter by hand" message. The intake
  flow uploads the file to storage FIRST (<org>/intake/<uuid>-<name>,
  resumable over 6 MB) and the server reads it by path, the same
  no-request-body rule as scans; an abandoned intake removes its
  object. The 156EZ extraction is now
  { farms: [...] } (one entry per distinct farm; legacy single-farm
  extractions still read); the review shows one card per farm with its
  base acres grid, and confirming offers to create or update every farm
  at once. AI-FIRST INTAKE (the one upload path, components/documents/intake/
  IntakeFlow.tsx): drop the file, confirm what the AI found, save. ONE
  forced-tool pass (/api/extract kind=intake, record_document_intake)
  returns the proposed doc_type with confidence, a specialized_kind when
  the file is really a lease / timber contract / timber settlement /
  tax statement / rent payment, property_hints, matched_properties
  (each citing its SIGNAL parcel|fsa|name|alias|county and the printed
  value), matched_entity, and fields (the union of every per-type
  schema, so EXTRACTED_FIELDS renders them unchanged). The call carries
  the org's matching context: property names with county/state,
  parcel numbers, FSA farm numbers, acres, and entity names with
  confirmed entity_aliases. The intake reads the first 20 pages; a
  156EZ packet longer than that gets the full chunked farm scan inside
  the same request. DETERMINISTIC VERIFICATION (lib/documentMatch.ts
  verifyMatches, unit tested in documentMatchVerify.test.ts): a parcel
  claim must match parcelKey() of a parcel on that property, an FSA
  claim a digits-only farm number on it, a name claim must appear on
  the page, an alias claim must match (normalizeOwnerName /
  ownerSimilarity) the entity that holds the property or one of its
  aliases, county counts only when the property is the only one in
  that county; anything that fails is DOWNGRADED (never shown as a
  match), so no guess wears real confidence, and no match = the
  property picker starts empty. The confirm screen (always shown; file
  preview beside on desktop, above on mobile) has the type dropdown
  preselected with a confidence hint, the properties multi-select with
  verified matches pre-checked and their why lines, the entity line
  when verified, the type's fields in the shared amber editor
  (components/documents/ExtractedFieldsEditor.tsx, also used by
  re-scans), a title, and an optional specific record; nothing saves
  until Save writes the document, type, links, and reviewed fields
  together. SavedPanel then offers Plot boundary (when applicable),
  Create or update N FSA farms (156EZ), Open, Upload another.
  CONTEXT-AWARE ENTRY: EntityDocuments opens the same flow with the
  page's record as the default attachment (plus its property link);
  when a verified match points elsewhere a non-blocking note ("this
  deed appears to describe River Place") offers Switch or Attach to
  both; when the AI agrees or finds nothing the context wins silently.
  HANDOFF: a recognized specialized_kind shows a banner whose one tap
  parks the File in IndexedDB (lib/fileHandoff.ts, one-time key, 10
  minute TTL) and opens /leases/new, /timber-sales/new, /taxes/upload,
  or /income (rent upload, also timber settlements) with ?handoff=key;
  those clients pick the file up and run their existing extraction;
  nothing is saved by the handoff. MANUAL PATH: a quiet "Enter details
  manually instead" link on the upload and confirm screens switches to
  the plain form (file kept; with proposals present it asks whether to
  keep them as starting values); manual and AI never render side by
  side. FAILURES (unreadable file, error, 429) drop into the manual
  form with the file attached and a plain message; no retry loop.
  Asset pages keep a quick Add photos button (gallery, no reading).
  DELETE: Documents page rows and property pages offer Delete; a
  document linked to several properties viewed through one of them
  asks Remove (from this property only) or Delete everywhere;
  otherwise confirm and delete the file and row. The older classify
  kind and the per-type scan kinds remain for re-scanning saved rows.
  UNFILED DOCUMENTS (migration 0024): documents.entity_type gains
  'organization' (entity_id = the organization id); with nothing
  checked the document saves as Unfiled; /documents shows an amber
  Unfiled section at the top, an Unfiled option in the property
  filter, and Edit properties re-points the primary attachment to the
  first property chosen (or back to Unfiled).
  MULTI-PROPERTY DOCUMENTS (migration 0023): document_properties
  (org RLS, composite FK to properties, unique per document+property,
  backfilled from every property-attached document) lists EVERY
  property a document applies to; documents.entity_type/entity_id stay
  the PRIMARY attachment (the page's record, a chosen specific record,
  else the first property); rows show linked properties as chips with
  Edit properties; property filters follow the links.

Phase 2 tables (all with the same org RLS + composite property FK):

- timber_stands: property_id (required), name, stand_type (planted_pine |
  natural_pine | hardwood | mixed | other), species, year_established,
  site_index, last_thinning_year, last_burn_year, notes, MultiPolygon
  boundary, generated acres.
- roads: property_id (required), name, road_type (gravel | dirt | paved |
  field_road | other), notes, MultiLineString geom, generated length_feet
  and miles.
- assets: ONE table with a type system. property_id (nullable),
  asset_type (well, irrigation_pivot, underground_pipe, riser, shop,
  shed, barn, grain_bin, grain_bin_site since 0035, house, fence,
  pond_dam, other; an
  irrigation_lateral type existed briefly in 0013 and was removed in
  0015 with zero rows), name (only required field), geometry accepting Point/Line/Polygon, year_installed, condition
  (excellent/good/fair/poor), estimated_value, notes, details jsonb
  (type-specific fields validated in the app against lib/assetTypes.ts,
  which drives the dynamic forms and panels), parent_asset_id
  (self-reference, generalized 2026-08-29 from canLinkToWell to
  AssetTypeDef.parentType/parentLabel: pivot/riser/pipe link to their
  supply well, a grain_bin to its grain_bin_site; composite FK
  keeps it in-tenant; deleting a parent detaches children, set null),
  is_active (deactivate instead of delete to keep history).
  GRAIN BINS ARE CAPACITY-FIRST (2026-08-29): capacity_bu is the
  headline on the map panel and asset page; the diameter_ft spec field
  and the circle placement are RETIRED for bins (migration 0035
  converted circle-drawn bins to pins at their centers; noCircle on
  AssetTypeDef also excludes the generic mapManaged footprint
  diameter, and ROUND_ASSET_TYPES is now empty - the circle tool
  itself remains for other types). GRAIN BIN SITES (letter BS): pin or
  outline; the site's panel and page lead with TOTAL capacity summed
  over child bins, list the bins tappably, and offer "Add bin to this
  site" (map: crosshair placement with parent + property prefilled
  via binSiteParentRef; page: creates an unplaced bin). On the map the
  site marker's label carries the total ("North bins (124,000 bu)")
  and child bin pins render only past zoom 13.5 (assets-child-circle/
  letter/name layers filter on the parentId feature prop rowsToFC
  stamps; the base assets layers exclude parented bins; no Mapbox
  clustering - the assets source mixes geometries). The Assets page
  groups by type automatically (Irrigation / Storage / Buildings /
  Other with count, value, and bushel subtotals; sites nest their
  bins; a single-type filter collapses flat); the dashboard's Grain
  bins tile keeps counting individual bins.
- Views timber_stands_geo / roads_geo / assets_geo mirror the Phase 1 *_geo
  pattern. public.set_geometry(entity_type, id, geojson) generalizes
  set_boundary to every entity type (polygon types incl. utility
  easements since 0017 / line types roads / any for assets, validated
  per type); the app writes all geometry through it.

Phase 3 tables (migration 0003; all with org RLS + composite FKs):

- tenants: name, contact_person, phone, email, mailing_address,
  insurance_on_file + insurance_expires (drives insurance badges and the
  hunting lease warning), notes. One tenant holds many leases.
- leases: tenant_id (restrict delete), lease_type (agricultural | hunting),
  name, status (draft | active | expired | terminated), start/end dates,
  auto_renew, termination_notice_days, rent_structure (cash | flex |
  crop_share; null for hunting), terms jsonb (structure-specific fields
  defined in lib/leaseLogic.ts, same pattern as asset details),
  payment_schedule jsonb (1-4 entries: label, month/day, percent or fixed
  amount), special_provisions.
- lease_lands: lease -> property (+ optional field) with editable
  leased_acres (prefilled from GIS acres; contract acres often differ).
  Total leased acres rolls up from these links.
- lease_year_assumptions: per (lease, year) jsonb for projections (flex
  bonus estimate; crop share holds a crops ARRAY, one entry per crop
  grown that year with crop/acres/yield/price/shared expenses plus
  per-value provenance tags; rows saved in the pre-multi-crop
  single-crop shape still read via lib/leaseLogic.ts cropAssumptions()
  and projected rent sums the entries).
- timber_sales: sale_name, buyer_name (free text) + optional
  buyer_tenant_id, sale_type (lump_sum | pay_as_cut), status, contract
  date, harvest_deadline, performance_deposit, sale_acres, lump_sum_price,
  stumpage_rates jsonb, payment_schedule jsonb (split lump sums: label,
  due_date, amount). Migration 0018 adds harvest_type (clearcut |
  first_thinning | second_thinning | select_cut | salvage | other),
  delivered_net boolean (delivered-price arrangements: mill price minus
  cut-and-haul model as pay_as_cut with per-product NET rates and this
  flag, no separate structure), and allocation_method (by_acres default
  | manual | none). Products cover the Southeast list: pine sawtimber,
  pine chip-n-saw, pine pulpwood, hardwood sawtimber, hardwood
  pulpwood, poles/pilings, veneer/peeler, crossties, topwood/chips,
  plus custom slugs. Rate entries are { product, label, rate, unit
  ('ton' default | 'mbf'), log_scale (doyle default | scribner |
  international, MBF only) }; pre-0018 { price_per_ton } rows read
  forever via normalizeStumpageRate in lib/leaseLogic.ts.
- timber_sale_stands: join to Phase 2 timber_stands; 0018 adds
  allocation_pct (manual allocation percentages).
- timber_settlements: pay-as-cut entries (date, lines jsonb, stored
  total_amount, check number; 0018 adds period_start/period_end and an
  allocation jsonb override: null inherits the sale's method, else
  { method, percents }). Lines are { product, label, quantity, unit,
  rate, amount, load_count?, date_from?, date_to? }; legacy
  { tons, price_per_ton } rows read via normalizeSettlementLine.
  Settlements count directly as received timber income; not duplicated
  into payments. Allocation math lives in lib/timberAllocation.ts
  (unit-tested): by_acres splits by mapped stand acres (equal split
  when no stand has acres), manual uses stored percentages as-is
  (under-100 leaves a remainder unallocated), rounding drift lands in
  the last stand so cents add back up.
- expected_payments: generated rows (year, label, due_date,
  expected_amount) referencing exactly one of lease_id / timber_sale_id.
  Generated by the app (lib/leaseLogic.ts) from terms + schedule +
  assumptions; regeneration deletes/recreates ONLY rows with no payments
  attached. Status (upcoming / due soon 30d / past due / paid / partial) is
  computed, not stored. Rows are individually deletable in the payments
  section (recorded payments against a deleted row become unscheduled
  via the set-null FK). Generation is OPTIONAL for income projections
  (see /income); it exists for dated installments to track and record
  against.
- payments: actual receipts (date, amount, method/check, memo), optionally
  linked to an expected_payment, or unscheduled against the lease/sale.
- documents entity_type check extended with tenant, lease, timber_sale.

Phase 4 tables (migration 0004; org RLS + composite FKs; also adds the
missing unique (id, organization_id) on parcels):

- county_tax_defaults: per-county editable due/delinquent month+day.
  App fallback is the Alabama calendar (due Oct 1 of the tax year,
  delinquent Jan 1 following; a delinquent month at or before the due
  month means next calendar year). lib/tax.ts applies these.
- PROPERTY TAXES, REBUILT FOR HOW COUNTIES BILL (2026-08-21, migration
  0030). HEADER (tax_statements): tax_year, county, state,
  authority_name, account_number + account_kind (account_number |
  receipt_number | key_number | parcel_number | bill_number | other:
  whatever the county bills on, so uniqueness works everywhere),
  taxpayer_name_printed and care_of_printed AS PRINTED, entity_id +
  entity_evidence (matched landowner entity), source_document_id,
  amount_due (the statement total; column name kept), line_total,
  reconciled, due_date, delinquent_date (from the document when
  printed, else the county calendar), notes. Unique partial index
  (organization_id, county, coalesce(state,''), account_number,
  tax_year). LINES (tax_statement_lines): line_no, tax_year
  (denormalized), line_type real_property | personal_property,
  identifiers jsonb [{label as printed, kind, value as printed,
  normalized}], appraised_value, assessed_value, tax_due, exemptions,
  legal_description, property_address, acres, parcel_id (nullable),
  match_source identifier | manual | name | spatial | migrated,
  match_evidence, confirmed; partial unique (parcel_id, tax_year) so
  one line per parcel per year across every statement. RECONCILIATION
  (lib/taxSegment.ts reconcile): lines must sum to the header within
  $0.01; the gap is shown on the review screen and the statement card,
  never hidden; a gap does not block confirming. PAYMENTS stay at the
  statement level (one check pays an account; partials); expense
  allocation derives from lines (lib/tax.ts allocateByLines: pro rata
  by line tax) so parcels, properties, and entities carry their part;
  personal property lines roll up to the statement's entity, never to
  a parcel, and are excluded from parcel completeness. Completeness,
  rollups, the dashboard card, parcel pages, the Ask taxes_status tool
  (its broken column names fixed), and the income allocation all
  re-key off LINES. Status stays computed (taxStatus on the header).
  THE UNIVERSAL IDENTIFIER SYSTEM (lib/taxIdentifiers.ts, unit
  tested): parcel_identifiers (parcel_id, kind from the seeded list
  parcel_number | apn | pin | ppin | account_number | key_number |
  receipt_number | property_id | geo_id | folio | alt_key |
  schedule_number | duplicate_number | bill_number | sbl | bbl | tmk |
  assessment_number | control_map | upc | other with its label,
  value as printed, normalized, source county_import | tax_statement |
  manual, source_ref, first/last seen; unique (parcel, kind,
  normalized)). The parcel's parcel_number mirrors in by trigger
  (private.mirror_parcel_number, SQL twin of canonicalParcel in
  private.canonical_identifier) so matching has ONE path.
  normalizeIdentifier = lib/parcelNumber.ts canonicalParcel (case,
  dashes/dots/spaces equivalent, leading zeros per segment, trailing
  zero-only segments); identifiersEqual also accepts the compact key.
  guessKind(label or GIS field name) and harvestIdentifiers(attrs)
  (county attributes -> identifiers, skipping acres/names/prose).
  EXTRACTION, TWO STAGES (app/api/extract/taxTools.ts): kind
  tax_segment reads every page's header in 8-page groups (county,
  state, billing_key + billing_kind, taxpayer, year, printed total,
  continuation flag, is_statement); lib/taxSegment.ts groupPages
  groups pages by county + normalized billing key + year (a
  whole-account bill repeats its number and total on every page, so
  ten pages group as ONE; unkeyed continuation pages follow the page
  before) and pre-labels the entity from entity_accounts. kind
  tax_statement reads ONE statement (pdf-lib slicePages of its pages;
  a photo whole) into the header plus EVERY line with EVERY labeled
  number as {label, kind, value}; unknown labels keep kind other with
  the label. Handwriting is the owner's notes: the prompts say so for
  every field. MATCHING (lib/taxMatch.ts, unit tested): matchLine is
  kind-aware first (a printed PPIN against stored ppin rows), then
  kind-agnostic on the normalized value (counties relabel the same
  number); evidence names the identifier ("PPIN 44521 matches parcel
  11 07 26 0 000 001.000 on Cottontown"); several parcels matching
  different numbers are listed, none chosen; personal property never
  matches; account numbers are WEAK (parcel-specific kinds decide
  first, 2026-09-08). THIRD TIER, THE COUNTY (2026-09-08, migration
  0042): when the local store has nothing, /api/gis/identifier-lookup
  asks the county's registered service for the printed number through
  its mapped identifier fields and matchLineViaCounty matches the
  answer to the organization's parcels by parcel number, then by
  overlap; a parcel outside the account is offered as an import; on
  confirm the county's identifiers and attributes save as county
  records so the next year matches locally. Full account in the
  2026-09-08 header paragraph. matchEntity: the C/O target is the signal (careOfTarget),
  the taxpayer stays as printed; entity names and entity_aliases
  through normalizeOwnerName + ownerSimilarity >= 0.75, with
  tokensMatch extended to two edits on 8+ letter words (AMBEMARLE,
  ALBERMALE, ALBEMARLE all meet). SELF-LEARNING (components/taxes/
  taxLearn.ts, the loop tested in taxMatch.test.ts and the fixture
  suite): confirming a line's parcel (auto or manual) upserts EVERY
  identifier printed on that line onto the parcel (source
  tax_statement, source_ref the line); confirming a statement's entity
  registers county + account to it (entity_accounts) and saves the
  printed taxpayer variant as an entity alias when new (per-org alias
  uniqueness, never stolen). First year in a county may need one
  hand-confirmation; every later year matches on the numbers learned
  from the county's own paper. COUNTY IMPORT FEEDS THE STORE: features
  keep their raw attribute set (parcels.attributes, attributes_source,
  attributes_fetched_at; trimmed of Shape_* keys, 60 keys, 200 chars)
  and harvestIdentifiers writes parcel_identifiers at import (KCS
  layers carry PPIN); Settings > Admin > Parcel identifiers offers
  "Re-harvest identifiers from stored attributes" (POST
  /api/parcels/reharvest) and "Fetch attributes for parcels imported
  before retention" (POST /api/gis/parcel-attributes, by parcel number
  against the active registry service, parcelsEqual picks the
  feature); parcel pages list identifiers with remove and inline add.
  UPLOAD (/taxes/upload, rebuilt): drop PDFs or photos (several),
  each uploaded by storage path; segmentation progress; a statement
  LIST (county, billing number with its kind, taxpayer with the entity
  chip and evidence, year, total, line count, page range,
  reconciliation chip, Ready / Needs: ...) with Confirm all ready and
  per-statement Confirm; expanding shows the editable header (amber on
  unsure), the lines with identifier chips (add / remove re-runs the
  match), values, line type toggle, the match select with candidates
  and evidence, Create the parcel, or leave unmatched; a duplicate
  billing key for the year is skipped with a link to /taxes; a line
  duplicate (the partial unique index) rolls the statement insert
  back. Confirm writes the header, the documents row (entity_type
  tax_statement, doc_type tax_statement since 0039, title "<County>
  County property tax <year> (<account>)"; a failed documents insert
  now rolls the statement back and surfaces) as source_document_id, the
  lines, then the learning.
  /taxes lists statement cards with expandable lines, an Unmatched
  LINES section with Match to parcel (learning on confirm), payments
  at statement level, ?year= and ?statement= (expand + scroll, the
  documents deep link) honored, delete removes the attached
  documents and says so. FIXTURES: fixtures/tax-statements/ holds the
  three real 2024 statements (Lawrence whole-account, Colbert PPIN
  only, Morgan parcel + key + receipt); lib/taxFixtures.live.test.ts
  (TAX_FIXTURES_LIVE=1) runs the real two-stage extraction and writes
  <name>.expected.json snapshots; lib/taxFixtures.test.ts runs on the
  snapshots every time (segmentation groups the Lawrence pages as one,
  reconciliation, PPIN capture and the learn-once loop, Morgan's three
  numbers with the spaced parcel format, typo'd Albemarle names,
  personal property parcel-free, dates). The suites skip until the
  PDFs and snapshots exist.
  VERIFIED ON THE LIVE DEPLOY (2026-08-21 night, the three real 2024
  statements through /taxes/upload, reviewed, not confirmed): Colbert
  reads as one statement (account 1234, $510.10, two PPIN lines 2471
  and 2661, reconciles, taxpayer "ALBEMARLE CORP/ THE" matched the
  entity); Morgan as two statements (keys 678 and 1066, receipts
  48042 and 47675, parcels in the county's spaced format matched, all
  three numbers captured); Lawrence (24 pages) as 13 statements with
  the whole-account bill 8080 grouped as ONE (pages 3 to 14, 45
  lines, $13,647.18, reconciles to the cent; 39 lines matched on
  PPINs harvested from the Lawrence layer, the rest are parcels not
  yet in Turnrow), the typo'd AMBEMARLE / ALBERMALE names and the C/O
  form matched Albemarle. Two lessons fixed the same night: a
  multi-page statement is read in 3-page parts and merged (one reply
  cannot carry 45 lines), and identifier equality compares canonical
  forms, with the compact key only on RAW printed values (the compact
  key of zero-stripped strings loses segment boundaries: 013.000 and
  001.003 collided; lib/taxIdentifiers.ts sameIdentifier, tested).
  The Colbert county GIS service was down ("not started") so its two
  parcels have no PPINs yet; confirming the Colbert lines by hand once
  teaches them. The live snapshot writer needs ANTHROPIC_API_KEY in
  .env.local (the Vercel value is marked Sensitive and cannot be
  pulled) until Stuart added it on 2026-08-22; the snapshots are now
  committed (fixtures/tax-statements/*.expected.json) and the 9
  fixture tests pass: 13 Lawrence statements with 8080 as one 12-page
  statement of 45 lines reconciling to the cent, every line carrying
  parcel number and PPIN, the personal property statement parcel-free,
  Colbert and Morgan as described, due Oct 1 and delinquent Jan 1
  everywhere (the due_date tool wording now says the START of the
  payment window; the writer chunks statements like the route).
  NEW-STATE ONBOARDING CHECKLIST: (1) if the state's bills use a
  number not in IDENTIFIER_KINDS, add it to the check constraint in a
  migration, to IDENTIFIER_KINDS, its label, and a guessKind pattern;
  (2) register the county GIS service in Settings > Admin (parcel and
  owner fields) so imports harvest its identifiers; (3) add the
  county's due / delinquent calendar through "remember dates" on the
  first upload; (4) upload one year of statements and confirm matches
  by hand once; every later year matches on the learned numbers. No
  code changes otherwise.
- (legacy, pre-0030, kept for history) tax_statements: parcel_id nullable until matched (unmatched statements
  await resolution), tax_year, county/state/authority, parcel number and
  owner name kept verbatim as printed, assessed_value, amount_due,
  due_date, delinquent_date, notes. unique (parcel_id, tax_year) with a
  friendly duplicate error in the UI; status (unpaid / partially paid /
  paid / delinquent) is COMPUTED from tax_payments vs amount_due, never
  stored. Statement PDFs/photos attach via documents (entity_type
  tax_statement).
- tax_payments: paid_date, amount (partials supported), method/check,
  memo. Batch payment from the completeness view writes one row per
  selected statement sharing date and check number.

Phase 5 (migration 0005):

- profiles.is_platform_admin (settable only via SQL; profile updates are
  column-restricted) + private.is_platform_admin() for RLS.
- county_gis_services: the app's first GLOBAL table (no organization_id).
  All authenticated users read it; only platform admins write. Columns:
  state, county, display_name, ArcGIS service_url + layer_id, field
  mappings (parcel_field, owner_field, acres_field, situs_field, and
  since migration 0042 identifier_fields jsonb [{field, kind}]: the
  attributes holding PPIN, PIN, alt key, folio... auto-detected on
  verify and Re-verify, confirmed by the admin, used by imports, the
  per-county identifier refresh, and the tax matcher's county lookup), status
  (active | broken | untested), last_verified_at, notes, and (migration
  0038) nullable extent_xmin/ymin/xmax/ymax: the layer's WGS84 coverage
  bbox, captured by the admin verify test query and Re-verify (the
  county server answers returnExtentOnly with outSR=4326, no local
  projection math) and used by the map's Neighbors overlay to pick
  which service(s) cover the viewport (lib/gis.ts serviceExtent +
  bboxesIntersect, unit tested; a null-extent service is skipped,
  never guessed at). Seeded with
  Lawrence and Colbert County, Alabama (KCS-hosted MapServers behind the
  counties' ISV viewers), both live-verified during the build. Migration
  0008 seeds five more live-verified Alabama counties: Morgan (web5 KCS),
  Lauderdale (web5 KCS), Limestone (county-run ArcGIS at
  gis.limestonecounty-al.gov, KCS-built data, no deeded-acres field so
  acres_field is null and the app computes GIS acres), Madison (web3 KCS
  behind the login-gated revenue ISV; the MapServer itself is public;
  owner field PropertyOwner), and Franklin (web6 KCS, layer 105, parcel
  field ParcelID_GISlink). Each was verified with layer metadata, a
  sample record, and an owner LIKE query returning f=geojson parcels.
- parcels gains deeded_acres (county-supplied, shown beside computed GIS
  acres) and source (attribution text); parcels_geo view recreated with
  both.
- set_property_boundary_from_parcels(property_id): sets a property's
  boundary to the ST_Union of its parcels' boundaries (SECURITY INVOKER).

Phase 6 tables (migration 0006; org RLS + composite FKs; no geometry, the
farm API shares no boundaries, matching is by name + acres):

- farm_connections: one row per redeemed farmer share. label,
  api_key_encrypted (AES-256-GCM via lib/farmCrypto.ts, never plaintext),
  status (active | error | revoked), scopes jsonb (fields/plantings/yields
  booleans from the handshake), operation_name, landowner_name,
  field_count, last_synced_at, last_error (plain-language, shown in the
  UI), unique (id, organization_id).
- field_mappings: per (connection, remote_field_id). Snapshots of
  remote_name/remote_acres/remote_farm_name, and EITHER local_field_id OR
  local_property_id (both composite FKs), status (suggested | confirmed |
  ignored). Sync refreshes snapshots and inserts new remote fields with a
  best-guess suggestion (name similarity + acres within 10%) but NEVER
  changes a status; only the user confirms or ignores.
- farm_field_data: synced plantings/harvest per (connection,
  remote_field_id, crop_year, crop): planted_acres, irrigated_acres +
  dryland_acres (migration 0014; the partner /plantings payload carries
  the practice split), planting_date,
  varieties jsonb, harvested_acres, harvest_status (migration 0033:
  'complete' | 'in_progress' | 'unharvested' from the partner
  /production payload, the same classification the tenant's own Yields
  page shows; null on pre-status rows, which fall back to the old
  harvested-acres inference), production_units (null when the farmer
  did not share yields), production_unit, yield_shared, raw payload jsonb.
  Upserted on every sync; the app always renders from this table so farm
  data keeps working when the farm software is unreachable.
  THE HARVEST COMPLETION RULE (2026-08-25, lib/farmDisplay.ts
  harvestState / yieldPerAcre, the single source every display uses): a
  yield presents as ACTUAL only when harvest_status is complete, and a
  per-field actual is production / HARVESTED acres (which the farm side
  sets equal to planted acres on completion and 0 mid-harvest, since it
  tracks loads, not acres-to-date; never divide before complete).
  In-progress fields show a Harvesting chip and the tenant's PROJECTED
  yield from farm_projected_yields, labeled, everywhere: Farm Data
  field tables, ag field pages, the map click panel, the Ask farm tool
  (harvest_status in its rows). Rollups (lib/farmRollup.ts): the actual
  figure aggregates ONLY complete fields weighted by harvested acres,
  and when a crop mixes complete and in-progress fields the chip reads
  "X of Y ac complete" beside the actuals-only number (CropYield
  completeAcres/cropAcres); never a silent blend. harvestedAcres /
  progress bars count only complete acres; the dashboard card says
  "harvest-complete" and adds "N ac being harvested". The lease Tenant
  Data panel (lib/tenantData.ts) shows an ACTUAL row only when EVERY
  mapped field is complete for the crop; partial harvest stays on the
  labeled projected path, which is what the Use helper then fills
  (kind tenant_projected).

Phase 6 server pieces:

- lib/farmApi.ts: typed client for the partner API (redeem, handshake,
  fields, plantings, production) with a 15s timeout; 403 share_revoked is
  recognized and mapped to a friendly "your farmer ended this share"
  state (connection status revoked, data retained).
- lib/farmSync.ts: syncConnection decrypts the token, reads the LIVE
  handshake FIRST and immediately rewrites the stored scopes display
  cache (+ scopes_checked_at, migration 0040), pulls current-year
  plantings/production, upserts farm_field_data (via the pure
  buildFarmFieldRow, unit tested in farmSync.test.ts so the
  harvest_status flag round-trips exactly as the partner API sent it,
  null on a pre-addendum payload), fetches marketing prices and
  projected yields when the live scopes grant them (outcomes recorded
  in sync_detail: ok | off | scope_off | error; a scope-403 corrects
  the displayed chip via FarmApiError.isScopeOff; other fetch errors
  never fail the sync), refreshes mappings, syncs tenants from
  entities, runs autoFillTenantAssumptions (tenant data into lease
  assumptions, hand edits never touched), and records last_error on
  failure.
  EVERY database write goes through must() and a rejected write fails
  the sync loudly (2026-08-31; before that all 11 writes discarded
  their errors). Used by connect, the manual Refresh now button, and
  the cron. Scope-flip fixture: lib/farmSyncScopes.test.ts.
- /api/farm/connect: POST a TRW-XXXX-XXXX-XXXX code; redeems it (one-time
  on the farm side), encrypts the returned token, creates the connection,
  runs the first sync.
- /api/farm/sync: POST (signed-in user picks the connections through
  RLS, then the sync itself runs on the SERVICE ROLE like the cron, so
  a user-role member's refresh is not silently rejected by 0034's
  admin-only farm_connections writes) and GET (Vercel cron, Bearer
  CRON_SECRET, service-role client; syncs every NON-REVOKED connection
  so an error status retries every run). vercel.json schedules it every
  6 hours; proxy.ts exempts the path from auth redirects.

Entity level (migrations 0007 and 0009; org RLS, same policy pattern):

- entities: the ownership level above properties (families hold land in
  LLCs, corporations, trusts, and their own names). name, entity_type
  (individual | llc | corporation | partnership | trust | estate |
  other), notes; unique (id, organization_id) as a composite-FK target.
  UNIFIED with the county-records owner matching: migration 0007
  created this table as owner_entities; 0009 renamed it, so a confirmed
  county grouping and a title-holding entity are the same row (migrated
  rows got a best-guess entity_type from their name, user-correctable;
  lib/entities.ts guessEntityType mirrors the guess for new imports).
- entity_aliases (renamed from owner_aliases; entity_id composite FK):
  alias (verbatim as the county printed it), normalized_alias
  (canonical form from lib/ownerNames.ts), source_county, source_state.
  Unique (organization_id, normalized_alias) makes re-imports
  idempotent. Written when the user imports from an owner group in the
  county import; later entity searches pre-group records whose
  normalized owner matches a known alias and show a "Known entity"
  badge, and (2026-08-30) the groups RANK by similarity to the entered
  name with known-alias groups pinned first, close matches capped at
  12, and the rest behind one "Show N more distant matches" expander
  with parcel/acre totals (rankOwnerClusters in lib/ownerNames.ts). Available for later reuse by the tax statement upload's owner
  matching, but the tax upload flow is unchanged.
- properties.entity_id: nullable composite FK to entities (a landowner
  with land in their own name is never forced to create an entity).
  Deleting an entity detaches its properties via the column-list form
  of on delete set null (PG15+), which clears only entity_id.
  properties_geo recreated with entity_id appended.
- documents entity_type check gains 'entity' (operating agreements,
  formation docs on the entity page).
- Future ideas, deliberately out of scope for now: ownership
  percentages/members within an entity, inter-entity leases, per-entity
  user permissions.

Government payments (migration 0021; engine in lib/gov/, ported from
the farm software per docs/GOV_PAYMENTS_PATHWAYS.md with payment
limits, Barchart futures, and SCO dropped):

- Per-org (org RLS + composite FKs): fsa_farms (farm_number, state,
  county, farmland_acres, cropland_acres, dcp_cropland_acres, notes,
  source_document_id; unique org + farm_number + state + county),
  fsa_farm_properties (farm -> property with allocation_pct 0..100,
  default 100; a split farm carries several rows), fsa_base_acres
  (commodity slug in corn, soybeans, wheat, seed_cotton, grain_sorghum,
  oats, barley, peanuts, canola, sesame; base_acres, plc_yield,
  tract_numbers text[]; unique farm + commodity), fsa_elections (farm x
  commodity x program_year: plc | arc_co | arc_ic; the app defaults to
  PLC when no row exists).
- GLOBAL admin-curated (select to all authenticated, writes gated on
  private.is_platform_admin(), edited in Settings > Admin: government
  payment program parameters): covered_commodities (seeded with the
  OBBBA 2025-2031 statutory reference prices, national loan rates,
  units, marketing-year start months: corn 4.10/2.42 MY9, soybeans
  10.00/6.82 MY9, wheat 6.35/3.72 MY6, seed cotton 0.42/0.25 MY8,
  grain sorghum 4.40/2.42 MY9, oats 2.65/2.20 MY6, barley 5.45/2.75
  MY6, peanuts 0.315/0.195 MY8, canola 0.2015/0.1009 MY7, sesame
  0.2015/0.1009 MY9; lint/cottonseed shares and month weights
  nullable), program_year_config (crop_year column kept so the ported
  resolver is verbatim; seeded 2025, 2026, 2027 with arc_guarantee
  0.90, arc cap 0.12, ERP olympic factor 0.88, ERP cap 1.15, payment
  factor 0.85, ARC-IC factor 0.65, sequestration 0.054; exact year ->
  most recent earlier -> earliest -> era defaults, non-exact flagged
  isFallback), arc_plc_price_data (commodity x program_year:
  effective_reference_price, mya_price_estimate, mya_price_final,
  wasde_midpoint, benchmark_price, source, note; seeded FSA-published
  ERPs corn 4.42, soybeans 10.71, wheat 6.35 and national benchmark
  prices 5.03 / 12.17 / 6.98 for 2025 and 2026), mya_monthly_prices
  (confirmed NASS months, source usda | manual with an audit note).
- GLOBAL server-refreshed (select only; service role writes, write-
  then-swap): fsa_benchmark_cache (unique data_year, state_code,
  county, commodity, practice) and fsa_benchmark_fetches (the 24 h
  per year x state guard against fsa.usda.gov).
- Math (lib/gov/govPayments.ts, pure, unit-tested with worked examples
  in the test names): PLC rate = max(0, ERP - max(MYA, loan rate)),
  gross = rate x PLC yield x base acres, net = gross x 0.85 x (1 -
  0.054) (corn ERP 4.42, MYA 4.10, yield 150, base 100 => 0.32 rate,
  4,800.00 gross, 3,859.68 net); ARC-CO guarantee = 0.90 x benchmark
  price x benchmark county yield, shortfall vs actual revenue, rate
  capped at 0.12 x benchmark revenue, same netting; flat fallback when
  no benchmark row (labeled "flat est." with the reason); ERP = min(1.15
  x statutory, max(statutory, 0.88 x Olympic average of the 5 lagged
  MYAs)) with an FSA-published ERP winning; MYA precedence final >
  manual > WASDE midpoint > NASS blend estimate (published months only,
  marketing-weighted, no futures); seed cotton blended monthly from
  lint cents/lb and cottonseed $/ton (0.43 / 0.57). PAYMENT-YEAR
  ATTRIBUTION: program year N pays October N+1; the +1 lives only in
  revenueCropYearFor / programYearFor / expectedArcPlcDate.
  lib/gov/govProjection.ts projectFarms (election default PLC, drivers
  and notes per row) + allocateToProperties by allocation_pct
  (unlinked farms roll to UNLINKED_FARM); lib/gov/govData.ts
  loadGovInputs / projectOrg / projectForPaymentYear are the ONE engine
  the page, the summary cards, the income line, and the assistant all
  call. No producer payment limits anywhere (the tenant's world).
- lib/gov/fsaImport.ts createOrUpdateFarmFromExtraction(supabase,
  orgId, extracted, { sourceDocumentId, propertyId }) turns a reviewed
  FSA-156EZ scan into a farm + base acre rows (fuzzy commodity
  matching via lib/crops.ts canonicalCrop; unmatched commodities are
  reported, never guessed); createOrUpdateFarmsFromExtraction handles
  a whole packet. PROPERTY LINKING BY FSA NUMBER: the farm links to
  every property whose fsa_numbers contain the farm number (digits
  compared); when several properties share one farm number the
  allocation_pct splits PRO RATA by each property's ag field acres
  (sum of fields.acres per property; rounding drift lands on the last
  property so the shares total 100; equal shares only when no field
  acres exist to weigh by). Only when no property carries the number
  does the farm link to the page the 156EZ was uploaded from. The
  result carries linkedProperties and the confirm message says
  "linked to River Place" or names farms still unlinked with a nudge
  to add the number on the property page or link on Government
  Payments. Called from the intake SavedPanel and the scan review with
  an explicit confirm; manual entry on /gov-payments works without a
  scan.
- Routes (session required): GET /api/gov/nass-monthly-prices
  (commodity + year; 24 h in-process promise cache; POST lets a
  platform admin save confirmed months), POST /api/gov/fsa-benchmark
  (cache-first lookup, fetch guard, data_year reported when an older
  file is served, not_found shape), POST /api/gov/mya-estimate (the
  blend for display; persists mya_price_estimate only for platform
  admins and never over a manual or final value).
- GOVERNMENT PAYMENT TREATMENT ON SHARE AND FLEX LEASES (explicit, not
  a defaulted percent; jsonb only, no migration): LeaseTerms carries
  gov_payment_treatment (landowner_share | tenant_retains, REQUIRED by
  the lease form on crop share and flex), gov_payment_share_pct
  (prefilled from landowner_share_pct when the landowner share is
  chosen, editable), gov_payment_received_via (fsa_direct |
  tenant_remits, required with landowner_share), and
  gov_payment_clause (verbatim from extraction). govPaymentTreatment()
  in lib/leaseLogic.ts resolves older leases in-app: a nonzero share
  reads as landowner_share (received via unknown, flagged "confirm"),
  otherwise tenant_retains, both flagged not yet chosen until saved;
  the lease form preselects that default with a note. EXPECTED ROWS:
  generateLeasePayments(lease, acres, assumptions, govShareByProgramYear)
  adds "Government payment share (program year Y)" rows due Y+1-10-01
  ONLY for landowner_share + tenant_remits (the lease page loads the
  amounts through govShareByYearForLease on the income engine); FSA
  direct and tenant retains never generate rows, so the rent-upload
  matcher never expects FSA money in a tenant check (RentUpload shows
  "FSA pays the government share directly; not expected in tenant
  checks" on such leases). lib/income.ts types generated gov rows as
  IncomeType "government" by their label (never blocking the rent
  projection for that year), skips the projection for a lease-year
  that has a generated gov row, and counts payments recorded against a
  gov row as received government income; govShareRows carries
  treatment/receivedVia/generated. The lease AI extraction proposes
  gov_payment_clause/treatment/share/received_via (amber, reviewed).
  Lease detail pages and /gov-payments show the treatment per lease in
  a plain sentence; the informational "generates about $X/yr to your
  tenant" line shows only when every share lease leaves the payments
  with the tenant; the Income page labels FSA-direct shares "paid by
  FSA directly".
- Leases: LeaseTerms.gov_payment_share_pct (jsonb only, default 0) on
  crop share and flex terms, edited on the lease form.

Lease price methods (migration 0012; price_method lives in leases.terms
jsonb): crop share and flex leases record HOW their average crop price
is established, and the app fills each year's price assumption from the
right source, always reviewed (amber until saved) and never auto-saved:

- manual (default, today's behavior); tenant_average (farm connection);
  rma_benchmark (public USDA data, zero connections needed); custom
  (AI-designed recipe, deterministically computed). The lease AI
  extraction suggests the method from the pricing clause and stores the
  clause verbatim in terms.pricing_clause for recipe setup.
- tenant_average: the partner API's Part A scopes (projected_prices,
  projected_yields, opt-in and default OFF on the farm side) sync into
  farm_marketing_prices (one aggregate number per crop by design:
  price, unit, is_final, as_of) and farm_projected_yields (per shared
  field x crop, basis expected|actual) alongside the normal cron +
  manual refresh; /farms cards show scope chips. Scope off / no
  connection is a quiet explanatory line, never an error, never an
  in-app request. Served on the lease page by the TENANT DATA PANEL
  (below), which superseded the old single-crop price card.
- STRICT CROP MATCHING (lib/crops.ts, unit-tested): tenant crop names
  and lease assumption crops are entered independently, so every
  tenant-data lookup keys through canonicalCrop/sameCrop/matchCrop
  (case-insensitive, trim, singular/plural tolerant, small synonym map:
  beans=soybeans, maize=corn, winter/spring wheat=wheat, rape/rapeseed=
  canola, milo/grain sorghum=sorghum, upland cotton=cotton). A card can
  never render a price whose crop does not match its row (the old card
  fell back to "any priced crop" and once showed a canola price on a
  wheat row); rmaConfigForCrop is equally strict once a crop is typed.
  Unmatchable tenant crops show under their own tenant-named row.
- MULTI-CROP ASSUMPTION YEARS: a crop share year holds one or more
  CropAssumption entries (wheat and canola on the same leased ground);
  the year row renders one sub-row per crop with + Add crop / Remove,
  and projected rent sums the entries (any started-but-incomplete entry
  keeps the year Incomplete). Legacy single-crop rows read untouched
  via cropAssumptions(); saving rewrites in the crops-array shape. No
  SQL migration (jsonb only). RMA and custom-recipe price cards render
  per crop entry, keyed to that entry's crop.
- TENANT DATA PANEL (components/leases/TenantDataPanel.tsx, aggregation
  in lib/tenantData.ts, unit-tested): sits above the assumption rows on
  crop share and flex leases with a mapped connection. One row per crop
  the tenant planted that crop year on this lease's ground (lease_lands
  resolved through confirmed field_mappings; property-level links cover
  all mapped fields on the property): crop (with a "not in this year's
  crops" chip when unmatched), planted acres on leased ground, yield
  labeled PROJECTED (tenant projected, acre-weighted) or ACTUAL (only
  once EVERY mapped field's harvest is complete for the crop, per
  migration 0033; mid-harvest the crop stays on the labeled projected
  path so Use never fills a partial actual), avg price with
  PROJECTED/FINAL badge and
  as-of date. PRACTICE SPLIT: when the farm data carries the
  irrigated/dryland breakout (plantings acres + projected-yields
  practices arrays), the panel shows one row per crop x practice and
  "Use all" creates practice-split assumption entries
  (CropAssumption.practice: irrigated | dryland | blended, default and
  legacy = blended; the year row has a practice select per entry and
  projected rent sums entries as before, unit-tested). ACTUAL yields
  are NEVER practice-split: the partner /production payload carries no
  breakout, so a harvested crop collapses to one blended ACTUAL row
  (never fabricated; a farm-side API addition is the path to split
  actuals). Scope not granted renders a quiet "Not shared" ONLY when
  nothing is cached (tooltip: the farmer controls sharing); cached
  numbers outlive a revoked scope, labeled by their as-of; crop/acres
  always work. Reads the local sync cache and shows last-synced; the
  panel's own Refresh button was REMOVED 2026-08-31 (the only refresh
  is the connection's: cron + Refresh now on /farms). Fills:
  "Use all" fills matched crops (or every crop when the year is empty),
  plus per-row and per-cell Use buttons; every filled value lands amber
  and saves only when the row is saved. NO SILENT OVERWRITE: Use all
  never replaces a saved value; conflicting cells show "saved X" with
  an explicit Use. Hand edits after a fill always win. UNIT BOUNDARY:
  cents-per-lb prices (cotton) display as "82.90 c/lb (fills as
  $0.83/lb)" and always FILL in dollars per the yield's native unit,
  so acres x yield x price stays in dollars (a raw 82.90 once inflated
  a projection 100x). Blank payment-schedule rows are ignored by
  expected-payment generation (default annual payment fallback), never
  silently generating nothing. PROVENANCE:
  tenant-filled values save a source tag (tenant projected / tenant
  final / tenant actual, with as-of date) shown subtly under the crop
  sub-row; hand-editing a value clears its tag.
- rma_benchmark: lib/rma.ts implements grain-tracker/docs/RMA_PRICING.md
  and was live-verified 2026-08-17 (Alabama corn 2026: projected $4.42
  Released in the Jan 15-Feb 14 window, harvest In Discovery Aug 1-31
  against ZCU26). Defensive Atom parsing with loud shape-change errors
  and name-boundary anchoring (ProjectedPriceBeginDate must not shadow
  ProjectedPrice), pickPrimaryRow (Conventional practice, preferred
  type, earliest actuarial date), statuses authoritative with
  day-N-of-M running-average labels, the single unit-conversion
  boundary (canola x50 to $/bu, cotton native), staleness daily
  in-window / weekly idle, write-then-swap via /api/rma-price (cache
  reads as the user; cache writes via the service role; a failed fetch
  returns the cached value flagged stale, never blanks it; no_offer is
  data). Per-lease terms.rma_config rows: crop, state (defaults from
  the leased properties), formula projected|harvest|average (average
  preselected). Covers corn, soybeans, wheat, cotton, canola.
- custom: /api/price-recipe turns a pasted or extracted pricing clause
  into a recipe (description, typed inputs with source hints manual |
  rma_projected | rma_harvest | tenant_average and human guidance, and
  an arithmetic expression) reviewed amber and editable before saving
  into terms.custom_recipe; honest copy that the AI structures the
  clause but fetches no bespoke market data. Yearly "Compute price"
  auto-fills sourced inputs, takes manual ones with guidance, evaluates
  with lib/priceExpression.ts (hand-written tokenizer/parser, never
  eval; malformed expressions rejected at save time) and shows the
  substituted formula ("(4.66 + 4.2) / 2 + 0.10 = $4.53") with Use
  this price.
- Flex leases show the method's resolved price card beside the bonus
  estimate as reference; the bonus stays a user-entered number.
- Unit tests: priceExpression (precedence, malformed, division by
  zero), rma (fixture parse, shadowing, conversions, staleness,
  formula resolution with mixed statuses), leasePricing (tenant card
  states, strict no-cross-crop rule, final-then-freshest preference,
  config resolution), crops (normalization, synonyms, no-confident-
  match), tenantData (leased-ground acres aggregation, strict crop
  keying, actual-over-projected, acre weighting, scope-off cells,
  unmatched crops), leaseLogic (multi-crop rent summing, legacy
  single-crop reads, incomplete-entry rule).

Timber Scan (migration 0011 + /api/timber-scan + /timber-scan/[id]):

- Proposes timber stand boundaries for a property automatically, broken
  out into pine/hardwood/mixed/wetland-hardwood, from the USDA NASS
  Cropland Data Layer via CropScape (30m annual land cover; endpoints
  and forest class codes 141/142/143 live-verified during the build;
  190 woody wetlands maps to hardwood with a prefilled bottomland
  note). Geometry AND class both come from the raster; no vision model
  ever produces geometry.
- timber_scans table (org RLS, composite property FK): cached scan
  result jsonb per (property, cdl_year); Rescan forces refresh.
- Pipeline (lib/timberScan/, unit-tested against a synthetic fixture of
  the classic north Alabama layout): classify pixels per class ->
  gentle lone-pixel despeckle (1px hardwood drains survive) ->
  pixel-center clip to the property boundary -> per-class pixel-edge
  polygonization (own tracer; class borders are coincident by
  construction, verified in the fixture test; only lossless collinear
  merging, because lossy simplification would break that guarantee) ->
  holes under 1 acre filled, slivers under 2 acres dropped unless
  elongated ~5x (drain shapes kept) -> per-polygon composition readout
  from pixels ("92% pine, 8% hardwood") -> reproject 5070->4326 (proj4)
  -> exact vector clip to the property line and difference against
  saved stands (never proposes what is mapped) -> ag field overlap
  flagged over 1 acre.
- Review page /timber-scan/[id]: summary banner (wooded acres + per
  class breakout), draft proposals over satellite in DRAFT-only colors
  (amber pine, sky hardwood, violet mixed, teal wetland; dashed), chips
  with class/acres/composition, per-proposal accept / remove / merge
  (across classes, composition re-blended, dominant re-suggested) /
  vertex edit / split with a drawn line (thin-buffer difference), an
  honest-limitations panel (30m accuracy, sub-100ft drains, same-type
  merging, young plantings invisible), and a confirm form per accepted
  stand (name defaults Stand N, pine requires the planted/natural
  choice, species prefilled Loblolly for pine only, wetland note
  prefilled) saving through the normal insert + set_geometry path.
- AI assist (/api/timber-scan/vision): planted vs natural for pine
  proposals only, on demand per stand or all-at-once, one Mapbox Static
  zoom-16 image + one claude-sonnet-4-6 forced-tool call per stand,
  never automatic; suggestions prefill amber-highlighted and unclear
  suggests nothing.
- Entry points: Timber Scan button on property detail, the map's
  property click panel, and the /timber empty state. The split tool was
  also added for EXISTING saved stands (map panel Split button: draw a
  line, largest part keeps the record, other parts become new stands
  with copied info).

The farm side lives in the separate grain-tracker repo (the Turnrow farm
software): migration 070_partner_shares.sql, share management UI at
/settings/shares (farmer picks a landowner + yields on/off, gets a
one-time code, can revoke), share-scoped partner API endpoints, and
docs/PARTNER_API.md documenting the whole partner API.

Functions and views:

- private.user_org_id(), private.user_role(): SECURITY DEFINER lookups used
  by every RLS policy (avoids policy recursion on profiles).
- private.handle_new_user(): trigger, creates a profile at signup.
- public.accept_invite(): SECURITY DEFINER; attaches a newly signed-up user
  to the org that invited their email, marks the invite accepted.
- public.set_boundary(entity_type, id, geojson): SECURITY INVOKER (RLS
  applies); repairs geometry with st_makevalid, extracts polygons, wraps as
  MultiPolygon, saves, returns recomputed acres. The app writes ALL
  boundaries through this.
- Views properties_geo / parcels_geo / fields_geo (security_invoker = true):
  same rows plus boundary_geojson (st_asgeojson), because the REST API
  returns raw geometry as binary hex. The app reads boundaries only from
  these views.

## Tenancy, roles, and entity-scoped access

- Signup is INVITE ONLY. Admin workflow for a new customer (Supabase SQL
  editor): insert an organizations row, then an invites row with the
  customer's email and role 'admin'. The customer signs up with that email;
  the onboarding page calls accept_invite() and connects them. Self-serve
  org creation (with a paywall) can be added later with a small migration.
- ROLES (migration 0034): 'admin' (was 'owner') and 'user' (was
  'member'); profiles.is_platform_admin stays orthogonal (global
  registries only). Admins see and manage everything in their org.
  USERS SEE ONLY THEIR GRANTED ENTITIES' DATA, enforced in RLS by one
  additive RESTRICTIVE policy per scoped table (<t>_entity_scope)
  ANDed with the untouched permissive org policies (rollback = drop
  the restrictive policies). entity_access(user_id, entity_id) holds
  the grants (admins are not listed; the role sees everything).
- The scope rules, per chain: properties by entity_id (NULL =
  admin-only); parcels/fields/pastures/wetlands/timber_stands/roads/
  cemeteries/land_sections/property_aliases/timber_scans via their
  property; assets/easements/maintenance_issues the same with NULL
  property admin-only (the Settings amber notice lists unassigned
  records); entities/entity_aliases/entity_accounts by granted entity;
  leases via ANY lease_lands property (no lands = admin-only), their
  assumptions/expected_payments/payments through the lease or sale;
  timber_sales via mapped stands, settlements through the sale; tax
  statements via a matched line's parcel OR the statement's own
  entity_id, lines by their parcel (personal property = admin-only),
  payments through the statement, parcel_identifiers by parcel; FSA
  farms via fsa_farm_properties, base acres and elections through the
  farm; farm_field_data/farm_projected_yields via a field mapping to
  an accessible property or ag field; documents via document_properties
  links or the primary attachment (tenant and Unfiled = admin-only),
  document_versions through the document. DELIBERATELY ORG-WIDE:
  tenants (including contact details, per spec - noted), reads of
  farm_connections (writes admin-only), farm_marketing_prices,
  county_tax_defaults, assistant_usage, profiles/invites/organizations.
  STORAGE stays org-scoped: paths are unguessable and the documents
  table is the only (filtered) index - an accepted boundary.
- Policy mechanics (hard-won rules): helper calls are HOISTED as
  scalar subselects CAST TO uuid[]
  ("= any((select private.user_entity_ids())::uuid[])" - without the
  cast Postgres parses ANY(subquery) and fails with uuid = uuid[]) so
  they run once per statement and use indexes; accessible-id ARRAY
  helpers (user_accessible_property_ids and friends, SECURITY DEFINER,
  org-checked) avoid per-row policy recursion; BOTH the write check
  AND the read-back read the new row's OWN columns, never a
  self-select (a same-statement self-read sees nothing: it rejects
  inserts via WITH CHECK, and - the 0037 lesson - rejects the
  INSERT..RETURNING read-back via USING, which is how PostgREST
  returns the new row; documents use
  can_access_attachment(entity_type, entity_id) on both sides, with
  document_has_accessible_link(id) as USING's second door, and
  tax_statements' USING carries the own-column entity branch);
  link tables
  (lease_lands, timber_sale_stands, fsa_farm_properties,
  document_properties) require BOTH sides on write so a user cannot
  graft their property onto another entity's record and escalate
  reads; parents whose access derives from children (leases, sales,
  farms, statements) cannot be CREATED by users - org-structure
  creation is admin work (cosmetic button gates on the leases,
  timber sales, and taxes pages; RLS enforces).
- Every aggregate surface (dashboard, income, gov payments, taxes,
  Farm Data, prints, exports) reads through the session client, so a
  user's totals are computed within their scope automatically; the Ask
  assistant scopes the same way (session client + SECURITY INVOKER
  assistant_query, unchanged). Service-role writers remain the global
  caches and the farm sync only.
- Members UI (Settings): role select per member (via SECURITY DEFINER
  set_member_role: admin-only, same org, never your own row), entity
  checkboxes per user-role member (entity_access, admin-write RLS),
  invites carry role + entity_ids (accept_invite copies both,
  validating entities belong to the invite's org), and the amber
  unassigned-records notice. Tests: lib/entityScopePolicies.test.ts
  (mirror; every scoped table must have its restrictive policy) and
  lib/entityScope.live.test.ts (RLS_TEST=1 gated; provisions a
  two-entity scratch org and two auth users on the LIVE project,
  asserts per-session table counts, assistant_query isolation, and
  the write rules, then tears down).
- proxy.ts (Next 16's rename of middleware.ts) refreshes the Supabase
  session and redirects: logged-out users to /login, logged-in users with no
  org to /onboarding (via the (app) layout's requireOrg()). No route
  gates by role; RLS is the enforcement everywhere.

## App structure

- app/(auth)/: login, signup, onboarding. Dark green (#14532d) background,
  stacked white logo.
- app/(app)/: authenticated shell. Header: white bg; the horizontal
  green logo stands ALONE (T mark on mobile; the "Landowner" wordmark
  came off the working banner 2026-08-20, and the auth pages keep
  their lockup). Tapping the logo goes home, which is the MAP: login,
  the root redirect, onboarding, proxy, and the PWA start_url all land
  on /map, and the nav order starts with Map, then Dashboard,
  Properties, Timber, Assets, Leases, Property Taxes, Income, Gov
  Payments, Documents, Ask, Farm Data, Import, then the "?" help
  button and a gear icon for /settings. The banner is FULL-BLEED
  (2026-08-29): the logo sits hard left and the nav takes the whole
  width (min-w-0 justify-end), which is what stopped the pills
  crowding at laptop widths; page content stays max-w-5xl centered,
  so header and content edges no longer align on wide screens
  (deliberate). Bottom tab bar on mobile (Map,
  Home, Properties, Leases, Income) with the "?" and the gear in the
  top bar. ONE SETTINGS PAGE (/settings): Members section (roles,
  per-user entity access, invites with entity grants, the
  admin-only unassigned-records notice; see Tenancy), Admin section (the
  platform-admin county GIS registry rendered inline via
  AdminGisClient embedded mode, platform admins only), an Admin
  "government payment program parameters" section
  (components/gov/AdminProgramParams.tsx editing covered_commodities,
  program_year_config, and arc_plc_price_data rows, platform admins
  only), and Sign out. /settings/members and /admin/gis redirect there.
  - /documents (DOCUMENT VAULT, redesigned 2026-08-21: ONE organizing
    system at a time): a single recent-first list of DocumentCards
    (components/documents/DocumentCard.tsx: group icon from
    DocTypeIcon.tsx, title, DocTypeChip, first two property chips
    plus "+N", the non-property attachment label, an amber Unfiled
    chip, date); the WHOLE card is one link to /documents/[id] and the
    only other control is a pencil (outside the link) for inline
    rename (Enter saves via renameDocument, Escape cancels). Search at
    the top (title, file name, search_text, attached-to label,
    property names, extracted highlights) with one compact select
    beside it (Unfiled, then Properties and Entities optgroups; value
    p:<id> / e:<id> / unfiled). TYPE NAVIGATION replaces the old
    always-on group headers: a slim left rail on desktop (All plus the
    eight taxonomy groups with counts; the selected group expands its
    types with counts) and horizontally scrolling chip rows on mobile
    (groups, then the selected group's types). Counts reflect the
    search and property filter but not the type filter. GROUP BY
    segmented control None | Type | Property (default None; Property
    lists a document under every property it links to, plus "Not on a
    property" and Unfiled); headers render only when chosen. Filters
    live in the URL (q, filter, group, type, groupBy; router.replace,
    Suspense-wrapped) so Back from a document page restores the view.
    Upload is the single primary button (IntakeFlow modal); amber
    links beside it only when non-zero: "Review N titles"
    (/documents/titles, title_reviewed = false) and "Type N untyped"
    (/documents/retype). Per-filter empty states ("No warranty deed
    documents yet. Upload one and Turnrow will read it.", "Nothing
    filed to River Place yet.", "Nothing matches 'x'."). Rows carry NO
    extracted-field clutter and no Open / Scan / Plot / Delete / type
    change / edit properties; all of that lives on the document page.
  - DOCUMENT TITLES (2026-08-21): documents.title is what every list,
    chip, search result, and entity-page section shows
    (lib/documentTitle.ts displayTitle; the cleaned file name is the
    display floor). proposeTitle(docType, extracted, fileName,
    { uploadedAt, propertyName }) is the ONE pattern generator, unit
    tested: "Warranty Deed - <grantor> to <grantee> (<year>)", "Survey
    Plat - <property or surveyor>, <acres> acres (<year>)", "FSA-156EZ
    - Farm <n> (<year>)" (several: "Farms 1, 2"), "Title Insurance -
    <property or insurer> ($<amount>, <year>)", determinations "<Type>
    - Tract <n> (<year>)", generic "<Type> - <parties> (<year>)";
    missing pieces drop cleanly and nothing extracted gives "<Type> -
    <cleaned file name>". The intake tool's title field carries the
    same pattern (TITLE_PATTERN_HINT in vaultTools.ts) so the AI's
    proposal matches; the confirm screen's Title stays editable; Save
    uses the user's title, else the AI's, else proposeTitle. New
    uploads save title_reviewed = true. Migration 0028 set every
    empty title to the cleaned file name; /documents/titles
    (TitlesReviewClient.tsx) is the ONE-TIME REVIEW of rows with
    title_reviewed = false: DocTypeChip, current title, an input
    prefilled with proposeTitle (first linked property's name as the
    property), file name small; Enter saves (renameDocument) and
    focuses the next row, Escape restores the proposal, "Use proposed
    for all", "Apply N" (sequential with progress), per-row Keep
    current; "All titles reviewed" when empty.
  - /documents/[id] (THE DOCUMENT PAGE, 2026-08-21, the summary
    template family: app/(app)/documents/[id]/page.tsx server load of
    the row, document_properties with evidence, document_versions,
    properties, the uploader profile, an fsa_farms row by
    source_document_id, and the primary non-property attachment's
    label and href; DocumentPageClient.tsx). SummaryHeader with
    breadcrumb Documents / title, type badge, key figure = the first
    extractedHighlight, and FOLLOW-ON ACTIONS as buttons: Plot
    boundary (canPlotBoundary), View FSA farm (156EZ), View easement
    (linked_easement_id), View boundary (/map?focus=<produced
    boundary>). Layout: components/documents/DocumentPreview.tsx left
    (sticky on desktop, above on mobile): PDFs rendered page by page
    with pdfjs-dist 4 (dynamic import, worker via new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), Prev /
    Next and "n of m"), images inline, other types a file card; a
    render failure falls back to an Open link. Info panel, every
    field editable IN PLACE: title (pencil, Enter / Escape,
    renameDocument); doc_type (DocTypeSelect; after saving a change
    the page offers "Rescan as <type>?", which POSTs /api/extract by
    storage path with the new scanKind and opens DocumentReview);
    attached properties as chips with their evidence line
    (document_properties.evidence, written by the intake from the
    verified why lines; setDocumentProperties only inserts and
    deletes so evidence survives edits) and Edit via
    PropertyMultiSelect, plus the primary non-property record as a
    link; extracted fields (ScanDocumentButton: Extracted / Edit /
    Rescan through the standard amber review; every reviewed save
    appends { at, kind } to documents.extraction_history via
    recordExtraction); notes (documents.notes, Save). Utility row:
    Download (signed URL), Replace file (replaceDocumentFile in
    classify.ts: uploads the new object, parks the old file as a
    document_versions row, re-points storage_path / file_name /
    content_type / size_bytes; the record, links, fields, and notes
    stay; "Previous versions" lists them with Download), Delete
    (confirm; deleteDocumentEverywhere removes the current file and
    every version's file, then the row; links cascade). Footer:
    uploaded by (profiles.full_name or email) and when, original file
    name, size, extraction dates. EntityDocuments (every entity page)
    and DocumentLinks (read-only lists such as a stand's sale
    contracts) now LINK here (title, chip, property chips, date) and
    no longer open the raw file or carry per-row controls; asset
    photo galleries keep Add photos and photo delete, and the plot
    page's breadcrumb links back here. /documents/retype rows link
    here too.
  - PLOT TARGET DEFAULTS (2026-08-21 fix): the preview's Replace /
    New parcel target starts on the document's OWN property (or its
    parcel's property), else follows the nearest boundary found at
    resolve time until the user picks one; it never defaults to the
    first property alphabetically (that sent a Courtland deed's
    preview to Albemarle-Trinity near Trinity and stretched the map
    miles east). The preview warns when the chosen target sits more
    than 2 miles from the plotted tract (naming the nearest boundary)
    and when the description's "containing N acres" differs from the
    plot by more than 25% (a creek- or road-bounded portion of a
    section plots as the whole section; draw by hand or import the
    parcel from county records).
  - /documents/[id]/plot (PLOT BOUNDARY FROM THIS DOCUMENT, the
    flagship, on deeds, plats, and legal descriptions): a three-step
    mobile-first stepper (app/(app)/documents/[id]/plot/PlotClient.tsx,
    components/documents/plot/PlotMap.tsx). An HONEST LIMITATIONS panel
    heads the page: plot quality follows description quality; closure
    error is shown, never hidden; aliquot parts assume regular
    sections and government lots are approximations; the county GIS
    import remains the fast path when records and GIS agree. Step 1
    Extract: /api/extract kind=legal_description reads the document
    and classifies it (aliquot | metes_bounds | mixed | unknown; the
    raw result is stored under extracted.legal_description_extraction
    so reopening does not re-spend; a prior deed/survey scan's legal
    description text seeds it) into an amber review: kind toggle,
    verbatim source text, and either a tracts list (aliquot text,
    section, township + N/S, range + E/W, meridian HU/SS/TA/unknown,
    exceptions) or the CALLS GRID (bearing text with a live azimuth
    from parseBearing or a red "Unreadable bearing", distance, unit,
    curve fields, reorder/remove). Step 2a ALIQUOT: each tract queries
    POST /api/plss (state, township, range, section, meridian
    optional), which serves plss_cache first and otherwise the
    live-verified (2026-08-20) BLM National PLSS CadNSDI MapServer on
    gis.blm.gov (layer 1 townships, layer 2 sections; the section layer
    carries no township columns, so the where clause matches the
    PLSSID string STATE + MERIDIAN CODE + TTT + FRAC + DIR + RRR + FRAC
    + DIR + DUP, e.g. AL160040S0080W0 = Alabama, Huntsville meridian,
    T4S R8W; Alabama meridian codes 16 Huntsville, 25 St. Stephens, 29
    Tallahassee), then writes the cache with the service role; several
    candidates (meridian unstated) render as pick buttons with a mini
    map; lib/geo/aliquot.ts parses the chain ("NW1/4 of SE1/4", halves,
    spelled-out quarters, NWSE shorthand, "and" lists, less/save-and-
    except clauses, lots) and cuts the section by bilinear
    interpolation inside its four corners (quarter/half recursion from
    largest to smallest), unions tracts, differences aliquot
    exceptions, and notes lot approximations and exceptions that must
    be cut by hand. Step 2b METES AND BOUNDS: lib/geo/traverse.ts runs
    live (bearings in DMS and decimal in every common notation,
    azimuths, due directions; feet, chains, poles/rods, links, varas,
    meters, yards; curves by chord bearing + length or tangent
    radius + arc/delta with direction), with the CLOSURE card
    prominent (distance and 1:N ratio, color-coded: closed / good at or
    above 1:5000 / fair to 1:1000 / poor), area and perimeter, and a
    "Force close (compass rule)" checkbox clearly labeled as adjusting
    the drawn courses (Bowditch distribution, adjusted flag); then
    GEOREFERENCE on a satellite map: pick a reference property or
    parcel (the POB starts at its centroid), tap or drag the point of
    beginning, quick-pick the nearest boundary vertices ("Use NW
    corner"), and a rotation slider with typed value (-15 to +15
    degrees in 0.1 steps) for basis-of-bearing differences, the shape
    overlaid live through toGeoJSON (local tangent plane, the pivot
    meter constants). Step 3 PREVIEW AND SAVE: the plotted polygon
    (kelly) over the target's existing boundary (white), acres tiles
    plotted vs current vs deeded (parcels.deeded_acres), and an
    explicit Save-as choice: new property (name, county, state), new
    parcel (property + parcel number), replace an existing property
    or parcel boundary (confirm dialog states the old acres). Save
    inserts when needed, writes the MultiPolygon through set_geometry,
    and updates the document (produced_boundary_type/_id plus
    extracted.legal_description_plot: kind, closure, rotation, pob,
    plotted acres, target, saved_at) with a link to /map?focus=.
  - /gov-payments (GOVERNMENT PAYMENTS): a payment-year vs program-year
    toggle with the framing "2025 program year, paid October 2026",
    year chips, entity chips (like /income), headline tiles (projected
    on your land, your share under leases, prices in use with the MYA
    source state and a "Refresh from USDA NASS" action), then a table
    by entity > property > FSA farm > commodity: base acres, PLC yield,
    election (inline select writing fsa_elections), projected net
    payment, a Drivers disclosure per row (effective price, ERP,
    rate, benchmark revenue, guarantee, cap, flat flag, notes, and an
    FSA county benchmark lookup button), farm management on the same
    page (add/edit/delete farms, link properties with allocation %,
    base acres editor), and a plain-language METHODOLOGY panel (the
    formulas, sources and as-of dates, fallback notices, and the
    estimate disclaimer: FSA determines actual payments after the
    marketing year closes). GovPaymentsCard (server component) on
    /properties/[id] and /entities/[id] shows base acres per commodity
    and the projected payment for the current payment year when a farm
    is linked. INCOME: lib/income.ts gains IncomeType "government":
    govShareRows(inputs, paymentYear) allocates each lease's land
    (lease_lands -> property -> fsa_farm_properties, by leased acres
    over property acres) and applies gov_payment_share_pct; a nonzero
    share enters the Government payments row of both /income tables
    (projected, payment-year attributed); at 0% totals are untouched
    and informationalGovPayments renders "base acres on this land
    generate approximately $X/yr to your tenant" on /gov-payments and
    the summaries.
  - /ask (ASK ABOUT YOUR LAND, the data assistant): a mobile-first chat
    (components/assistant/AssistantChat.tsx; starter questions such as
    "How many acres do I own in Lawrence County?" and "Which parcels
    have unpaid 2025 taxes?"; a dashboard AskEntryCard with a one-line
    question box; ?q= deep link) streaming from POST
    /api/data-assistant (NDJSON lines: {t} text, {s} status such as
    "Looking at income for 2025" shown as chips, {d} done, {e} error;
    session required, org required, 30/h per user, claude-sonnet-4-6,
    system prompt cached, max 6 tool rounds, maxDuration 60). TWO TOOL
    TIERS (lib/assistantTools.ts): CURATED tools that run the SAME
    engines the pages use on the session client (list_properties,
    land_summary, income_summary, taxes_status, timber_sales_summary,
    farm_activity, easements_summary, gov_payments_summary via
    lib/gov/govData, each returning a plain-language sources list the
    model must cite: "across your 3 properties in Lawrence County"),
    and run_sql for the long tail: guardSql in lib/assistantSql.ts
    (unit-tested mirror) then supabase.rpc("assistant_query", {q}).
    ISOLATION GUARANTEE (migration 0022): assistant_query(q) is
    SECURITY INVOKER, so model-written SQL runs as the signed-in user
    under the same RLS policies as every page; the function strips one
    trailing semicolon and rejects any other semicolon or comment,
    requires SELECT or WITH, rejects write and admin keywords as whole
    words (insert, update, delete, merge, truncate, drop, alter,
    create, grant, revoke, copy, call, do, execute, refresh, lock, set,
    reset, comment, security, vacuum, analyze, cluster, reindex,
    listen, notify, into, pg_sleep, pg_read_*, pg_ls_dir, dblink, lo_*,
    FOR UPDATE/SHARE, which also catches data-modifying CTEs), sets
    `transaction_read_only = on` and a 5 s statement_timeout, wraps
    the query as `select * from (q) s limit 200`, and is granted only
    to authenticated. No service-role client exists anywhere in the
    assistant path; tenant isolation is the database's RLS, never
    prompt language, and that is the acceptance test.
  - /help and the "?" drawer (HELP CENTER): 26 topics in docs/help
    (getting-started, map, drawing, assets, printing, properties,
    entities, easements, import-county, import-files, timber,
    timber-scan, timber-sales, leases, lease-price-methods, taxes,
    income, documents, plot-boundary, gov-payments, farms,
    farm-activity, assets-page, settings, ask, help, plus
    _limitations.md listing what the app does not do, which heads the
    chat digest) compiled by scripts/build-help.mjs. /help groups
    topics like the nav with search (title > keywords > body ranking)
    and a topic view rendered by lib/helpMarkdown.tsx (safe subset),
    ?topic= deep links. The "?" button in the header opens
    components/help/HelpDrawer.tsx (right panel on desktop, bottom
    sheet on phones; Escape closes; lib/helpBus.ts openHelp({route,
    tab}) from anywhere) with four tabs: This page (lib/help.ts
    topicForRoute: longest route-prefix match, lowest order wins,
    related topics listed), All topics (search), How-to chat, and
    Contact support. HOW-TO CHAT (/api/support-chat): session
    required, 20/h, claude-sonnet-4-6 streaming text/plain, system
    prompt = rules + the compiled digest + the current page's topic,
    NO tools and NO user data; it says so ("I know how the app works;
    for questions about your own land and numbers use Ask") and points
    to Contact support when the app cannot do something. CONTACT
    SUPPORT (/api/support-contact): session required, 5/h, the server
    gathers user email, org, role, page, build (VERCEL_GIT_COMMIT_SHA
    short), and browser, accepts an optional screenshot (data URL
    under 2 MB, attached), sends through Resend with reply_to the
    user, and returns 503 with a clear message when unconfigured. The
    data assistant (knows your data) and the help chat (knows the
    app) stay deliberately separate surfaces.
  - /dashboard: stat tiles (total acres, properties, field acres, timber
    acres, wells, pivots, grain bins, buildings), static satellite
    thumbnail (Mapbox Static Images API) linking to the map, quick links.
    When the org holds land in more than one entity, an entity chip row
    (?entity= query param) scopes the stat tiles to one entity or "No
    entity"; alert cards and the map thumbnail stay org-wide.
  - /map: full-screen Mapbox satellite map. Property name labels always
    render (text-allow-overlap, zoom-scaled size, heavy halo) so they
    are never crowded out by basemap or parcel/road labels. Toggleable
    layers:
    properties (white outline), parcels (dashed light line; DEFAULTS
    OFF as clutter, and every user's layer toggle choices persist per
    browser in localStorage, defaults applying only to fresh state),
    ag fields (kelly green), pastures (warm tan), wetlands (steel
    blue), timber stands (per-type fills, see TIMBER STANDS below),
    roads (white line over dark green casing, labels along the line),
    easements (see the table entry: category-styled translucent fills
    and dashed outlines, conservation hatch, railroad ties, line
    easements on the same layers, category legend), and
    assets (dark green circle markers with a per-type letter, dashed light
    blue lines for pipe/fence, light blue fill + outline for drawn and
    circle footprints with the letter marker at the centroid, light
    blue pivot coverage shapes). PRINT BUTTON (top right): a print setup
    mode overlays a Letter-aspect frame (portrait/landscape, default
    landscape) and the user pans/zooms freely underneath it; the frame
    IS the printed extent (WYSIWYG). The panel has independent
    per-layer checkboxes prefilled from the live toggles, label on/off
    per layer (parcel numbers default off in print), crops and entity
    coloring, a title (defaults to the property name when the view is
    one property, else the org name) and a subtitle defaulting to
    today's date. Generate renders the framed extent on a hidden map
    at print resolution (devicePixelRatio override to 3, ~290 DPI on
    the printed map area, a true render with only the checked layers,
    preserveDrawingBuffer capture) and assembles the PDF client-side
    with jsPDF (components/map/printPdf.ts): map within margins, title
    and date, a legend of only the checked layers with swatches
    matching the map styles (timber types, crops, easement categories
    with hatch and railroad-tie swatches),
    a scale bar from the render's real ground distance, a north
    indicator, the Turnrow lockup (rasterized brand SVG with text
    fallback), and the Mapbox/OpenStreetMap attribution line. Progress
    shows during rendering; the file downloads as <title>-<date>.pdf
    (phones print from any PDF viewer; no window.print anywhere).
    PRINT ITEM EXCLUSIONS (per print session, never persisted): while
    the frame is up, tapping any rendered item toggles it out of the
    print; excluded items render ghosted (canvas-generated white slash
    pattern + heavy transparency + dashed gray outline in a dedicated
    print-ghost source; tapping a ghost restores it) and are absent
    from the PDF, its labels, and its legend presence checks. A
    counter chip on the frame ("3 items hidden", tap to clear all)
    keeps state visible. The setup panel adds property chips (only
    when more than one property is in frame; excluding a property
    expands to its boundary plus everything on it, so the flat
    "entityType:id" exclusion set stays the single source of truth)
    and an expandable "Choose items" drawer listing only in-frame
    items as a Property > type > item tree with tri-state checkboxes
    and a filter box, two-way synced with the taps. Layer checkboxes
    stay the coarse control; item exclusions apply within checked
    layers.
    Click
    priority assets > roads > fields > timber > parcels > properties, with
    the same detail panel pattern (right card desktop, bottom sheet
    mobile). ONE-STEP ADD (2026-08-29): + Add opens the unified
    picker DIRECTLY (components/map/AddPicker.tsx; no intermediate
    menu). One scrollable panel holds every addable thing in grouped
    sections: LAND AND BOUNDARIES (Property boundary, Parcel, Ag
    field, Timber stand, Pasture/Grassland, Wetland, Cemetery with a
    plot-or-pin sub-step), LINES AND CORRIDORS (Road, Easement with a
    Line-or-Area sub-step, Fence), ASSETS (every asset type; point
    types get the Pin / Draw outline / Circle placement sub-step
    AFTER the type is picked, Underground pipe starts its line draw
    directly, Irrigation pivot goes straight to crosshair placement),
    and NEEDS ATTENTION (Maintenance issue: type, then pin/line/area).
    A type-to-filter box at the top matches label and hint, hides
    empty sections, and Enter picks the first visible card; it
    autofocuses on desktop only (a phone would pop the keyboard over
    the sheet). Desktop: a centered 42rem modal with a dimmed
    backdrop (backdrop click closes) and 3 columns per section so the
    whole set is visible with minimal scrolling. Phone: a full-height
    bottom sheet (below a top strip, above the nav) with 2 columns.
    Escape or the close button returns to the map from any step; the
    sub-steps keep their Back link. ONE-LINE TITLES (2026-08-29): no
    word breaking anywhere in the picker; titles are whitespace-nowrap
    at 13px semibold (14px from md up), sized so the longest current
    labels ("Property boundary", "Pasture/Grassland", "Underground
    pipe") fit a 2-column grid at a 360px viewport; the sizing
    assumption is commented in PickerCard so future type names get
    checked against it. Hints clamp to ONE line with an ellipsis and
    the full text on desktop hover (title tooltip) or a 450 ms touch
    long-press bubble (the long-press never also picks the card).
    Likewise the LAYERS toggle box: the left control column is
    11.5rem with 13px rows so every layer name ("Pastures/Grassland",
    "Maintenance issues", a future "Government payments") fits one
    line; the yardstick is commented in LayerToggle.tsx. MAP FILTER
    (2026-08-29): a Filter button under the Layers box opens a panel
    reusing the print setup's selection machinery, extracted to
    components/map/FilterTree.tsx (PropertyChips, the searchable
    tri-state ItemTree, TriCheckbox/triStateOf; the print panel now
    imports the same components): property chips hide a boundary plus
    everything on it (togglePropertyIn sweep over rowLists), the tree
    lists ALL rows (not frame-limited, unlike print), and the
    exclusion set persists per browser as turnrow.map.filter.v1
    (stale keys of deleted rows are harmless to inc()). Hidden items
    leave every live source AND label source through the same inc()
    seam the print uses (excluded = printOpen ? printExcluded :
    mapFilterExcluded - the print session's set takes over while the
    print panel is open and the filter's set resumes after); the
    button shows "Filter - N hidden" in amber, a floating amber "N
    hidden - clear" pill offers one-tap recovery when the panel is
    closed, and there is NO tap-to-ghost on the live map (that gesture
    stays print-only; live taps keep opening things). Layer toggles
    remain the coarse control the filter composes with. PICK FIRST,
    THEN DRAW: picking fixes
    the type for the session: the right tool loads (polygon vs line),
    the mapbox-gl-draw draft layers are recolored to that type's map
    color (components/map/drawColors.ts captures the theme's original
    paint values and restores them when the session ends), and the
    save form (NewBoundaryDialog with fixedType, or NewLineDialog with
    fixedKind) opens already set to the type with its inline fields
    visible from the start (timber stand type/species/year/notes,
    easement fields). Changing type = finish or cancel and start a
    new session. Multi-area sessions, the persistent (css-hidden) form
    state, Discard shape vs session Cancel, and Escape all carry over
    unchanged; the file import's per-feature type assignment is
    untouched. A point asset's placement sub-step offers Pin
    (crosshair placement: pan to line up, DRAG the crosshair itself
    anywhere on the map, or My location via GPS; Place here confirms
    wherever it sits; moving a pin reuses the same mode), Draw
    outline (polygon footprint drawn in the asset look; shops, barns,
    ponds), or Circle (center by crosshair, then a parametric
    mini-editor: draggable white center handle, blue rim handle, a
    typed Diameter input, live sq ft / acres; Save asks name +
    property suggested from the center). Grain bins (ROUND_ASSET_TYPES)
    list Circle first with a "Suggested" badge; every other type reads
    Pin, Draw outline, Circle; tapping an option IS the pick (no
    confirm button). CIRCLE FOOTPRINTS are parametric like
    pivots (lib/geo/circle.ts, unit tested): details carry
    footprint_shape = 'circle', center_lon/lat (mapManaged on every
    asset type), and diameter_ft; the polygon is derived and
    regenerated, never vertex-edited (the click panel's Edit circle
    reopens the editor; Circle footprint starts one for any non-pivot
    asset, using its pin as the center). For grain bins diameter_ft IS
    the bin's spec field, synced TWO WAYS: dragging or typing in the
    editor writes diameter_ft, and typing diameter_ft on the asset
    page regenerates the circle polygon through set_geometry
    (circleUpdateForDetails). Outline-drawn and circle assets render
    as their shape (light blue fill and outline) with the type letter
    marker at the centroid for low-zoom recognition (rowsToFC pushes a
    point feature for every polygon asset, the pivot P trick
    generalized); pins are unchanged; the click panel shows the
    footprint as square feet under half an acre, else acres, with the
    circle's diameter. Irrigation pivot (crosshair places the center,
    then the parametric coverage editor opens directly; Save asks for
    name + property, suggested from the center's location, and inserts
    the pivot with its parameters and derived polygon in one step);
    pivot coverage circles are their own thing and unchanged. Every save
    dialog preselects the property whose boundary contains the drawn
    geometry (same lib/geo/propertyMatch.ts logic as the file import)
    with a "Suggested from location" chip that clears if the user picks
    a different property. Geometry edits
    use mapbox-gl-draw vertex editing plus BOOLEAN EDITING for polygon
    boundaries (property/parcel/field/timber stand): the edit toolbar's
    Add area and Cut area buttons let the user draw a polygon that is
    unioned into or differenced out of the shape (turf), and the
    new-boundary save dialog offers the same before saving; results may
    be non-contiguous (MultiPolygon storage everywhere). The save dialog
    stays MOUNTED (css-hidden) through a whole multi-area session so
    the chosen type, name, and property never reset when another area
    is drawn. TWO-LEVEL CANCEL while building: "Discard shape" (button
    + Escape; mapbox-gl-draw keybindings are off so Escape is ours)
    removes only the in-progress polygon, keeping completed areas, the
    form, and drawing mode; the session Cancel confirms first when
    completed areas exist ("Discard 3 drawn areas?"). Acres/miles
    recompute server-side on every save. TIMBER STANDS render like
    fields: prominent per-type fills + solid same-color outlines
    (STAND_TYPE_COLORS in lib/assetTypes.ts: planted pine deep teal
    #0f766e, natural pine olive #6b8e23, hardwood burnt orange #c2410c,
    mixed deep violet #7c3aed, other gray; all checked distinct from
    kelly, the crop palette, entity outlines, the pivot light blues,
    and the light dashed Timber Scan draft palette; STANDING RULE:
    timber types never use hues adjacent to the field/crop greens),
    white name labels, and a "Timber types"
    legend in the control column listing only types present. PIVOT
    COVERAGE SHAPES: a parametric editor (never vertex editing; the
    geometry is derived and regenerated) with draggable center/radius
    handles, a typed feet input (the radius IS wetted_length_ft),
    Full/Partial toggle with two arc
    handles (compass bearings, clockwise sweep, live degrees, ~3
    degree snap to 90/180/270), live acres, and Save through
    set_geometry. Beyond the base circle/sector, exactly two manual
    tools (the earlier extension zones, skip sectors, towable
    positions, custom-shape conversion, and lateral type proved more
    than needed and were removed in 0015 after a check found no assets
    using them): + Add area draws a freehand polygon UNIONED into the
    coverage (corner-arm lobes, end gun reach, odd extensions; a
    corner machine is four small drawn lobes), and + Cut area draws a
    polygon DIFFERENCED out (ponds, waterways, obstacles). Drawn
    polygons list as removable chips in the editor. TWO ACRE NUMBERS:
    acres_covered (headline) = plantable after cuts; acres_watered =
    gross (base + adds); the panel shows "212.4 plantable of 218.1
    watered" when they differ. The saved polygon is the plantable
    shape (holes punch through to satellite). Details schema:
    center_lon/lat, wetted_length_ft (the radius), full_circle,
    start/end_bearing_deg, add_polygons, cut_polygons, all mapManaged
    (cleanDetails carries scalars AND arrays through form saves;
    pre-0015 'cutouts' still read). Pivots render light blue fill +
    solid light blue outline with the P marker kept at the center;
    panels show Coverage (Full circle or N degree sweep, plus added
    area count) and offer Add/Edit coverage (replacing raw geometry
    editing once a circle exists). lib/geo/pivot.ts unit-tests the
    geometry (pi r squared sanity, sector = full x sweep/360, add
    lobes grow gross, cuts reduce plantable only and punch real
    holes, details round trip including the legacy cutouts key,
    bearing conventions, wraparound sweeps, snapping). CSS-based fullscreen toggle (not the native Fullscreen
    API, so iOS modals stay visible). /map?focus=asset:<id> zooms to and
    selects an entity (used by list pages).
  - /import: upload GeoJSON/JSON, KML, KMZ, zipped shapefiles. Polygons
    can be assigned as property/parcel/field/timber stand, lines as
    road/pipe/fence, points as assets (with type). Preview map, per-feature
    review before saving, failures skipped and reported. Properties in a
    batch save first so other rows can reference them. Each feature's
    property assignment is SUGGESTED FROM LOCATION
    (lib/geo/propertyMatch.ts, unit-tested: sample points from the
    geometry scored against property boundaries by hole-aware
    point-in-polygon; majority containment wins, straddlers go to the
    larger side): the review row preselects the containing property
    with a "Suggested from location" chip the user confirms or
    overrides; with no convincing match nothing is preselected and the
    existing validation forces an explicit choice (previously every
    row silently defaulted to the alphabetically first property).
  - /properties, /properties/[id], /parcels, /fields: non-map browsing with
    acres totals and inline editing. The Properties section has two tabs
    (Properties, Entities; same pattern as the Leases tabs, and the nav
    highlights Properties for both). The properties list groups by
    entity with per-entity property counts and acre subtotals once any
    entity exists (flat "All" view one tap away via ?view=flat) and
    every property row carries an inline "Held by" entity picker with
    inline new-entity creation. Property detail shows and edits the
    holding entity the same way. Property detail also carries the
    RESTRUCTURING tools: every child section (parcels, fields, timber
    stands, roads, assets) has a "Move ... to another property" control
    with per-item checkboxes and a target property picker; moving is
    just a property_id update (composite FKs keep it in-tenant,
    boundaries and generated acres untouched, property outlines are NOT
    redrawn). Built so entity-shaped properties can be dissolved into
    real entities plus real properties. Property delete lives on both
    the list rows and the detail page (DeletePropertyButton): a
    confirmation spells out exactly what cascades (parcel/field/timber
    stand/road/asset counts) and warns when lease land links will be
    removed; leases, payments, and tax records are never deleted (tax
    statements on deleted parcels become unmatched via their set-null
    FK), and errors surface inline instead of silently redirecting.
  - /entities and /entities/[id] (Entities tab): list with per-entity
    type, property count, and total acres plus a "No entity" bucket of
    unassigned properties; create with name + type. Detail page: edit
    name/type/notes, properties with acre subtotals, the known
    county-record spellings saved from imports (entity_aliases), and
    documents (entity_type "entity": operating agreements, formation
    docs). Cleanup tools (org OWNERS only, UI hidden for members and
    server actions verify): "Merge into another entity" moves the
    source's properties, aliases, and documents to a chosen target
    (confirmation lists exact counts; storage paths do not encode the
    entity id so files stay valid) then removes the source; delete
    reverts properties to No entity (never deletes them), removes
    aliases (FK cascade), and deletes attached documents with their
    storage files (documents have no FKs, so this avoids orphans), all
    stated in the confirmation.
  - /timber: stands grouped by property with total timber acres and inline
    editing of stand info.
  - /assets: filterable list (property, type, show-inactive) with counts
    and total estimated value; rows link to /assets/[id] and zoom the map.
  - /assets/[id]: full editor: shared fields, dynamic type-specific form
    from lib/assetTypes.ts, supply well link, photo gallery
    (camera-friendly upload), documents, deactivate/reactivate/delete.
  - /settings: the one settings page (Members, Admin for platform
    admins, Sign out), described under the authenticated shell above.
    /settings/members and /admin/gis are redirects.
  - Leases section (one nav item, three tabs): /leases (list with status
    and acres), /tenants and /tenants/[id] (contact info, insurance badge,
    documents, their leases), /timber-sales.
  - /leases/new and /timber-sales/new: "Upload document and extract terms"
    is the primary path (PDF, or photo for timber contracts ->
    /api/extract -> claude-sonnet-4-6 with a forced tool call whose
    schema mirrors the form). The review form shows
    every extracted value; fields the model flagged as unsure are
    highlighted amber; extracted tenant names fuzzy-match existing tenants
    (suggested match) or offer to create one. The lease extraction also
    pulls every tract the document covers (description, acres, county,
    FSA farm numbers, tax parcel numbers) and lib/leaseLand.ts
    (unit-tested) matches each against existing properties: FSA and
    parcel numbers are strong evidence (digits-only comparison), name
    words, county, and acreage-within-15% supporting; a Leased land
    section on the review form preselects the suggested property per
    tract (amber until touched, source text quoted underneath), supports
    any number of properties on one lease (and manual + Add property
    rows), prefills leased acres from the document else GIS acres, and
    saves confirmed rows as lease_lands. Unmatched tracts stay visible
    with their document text and simply save unlinked (linkable later on
    the lease page). Multiple leases per property need no special
    handling (lease_lands is many-to-many). Nothing saves until
    confirmed; extraction failures fall back to the manual form. The
    source PDF is attached to the record on save. Manual entry always
    available.
  - /leases/[id]: terms editor, linked land with editable contract acres,
    per-year projection assumptions (flex bonus, crop share inputs),
    expected-vs-received payments table with status chips and inline
    payment recording, insurance warning for hunting leases, documents.
  - /timber-sales/[id]: linked stands with the allocation method
    (by_acres shares shown per stand, manual percentage inputs, or
    keep-at-sale-level; each settlement can override), lump-sum
    schedule with the same payments engine, or pay-as-cut settlements:
    manual entry in each product's unit (tons or MBF at contract
    rates, computed amounts), "Upload settlement" (below), running
    totals by product with the contract rate beside the dollars, and
    settlement history with period ranges and load counts. Marking a
    thinning-type sale completed offers (reviewed, per-stand
    checkboxes, editable year, never automatic) to set
    last_thinning_year on the linked stands. Documents.
  - TIMBER UPLOAD FLOWS (the 2026-08-20 wave): the contract extractor
    (kind=timber) understands lump sum vs pay-as-cut vs delivered-net
    (saved as pay_as_cut + the delivered_net flag), harvest type,
    tract description, rates with $/ton or $/MBF units and log scale,
    deposit, and penalty/BMP notes; the review form adds a Stands
    section (suggestions matched from the tract description by
    name/acres similarity in lib/timberMatch.ts, amber "Suggested from
    contract" chips, user confirms links and the allocation method)
    and the source file attaches to the sale (each linked stand's page
    lists the sale's documents read-only via DocumentLinks).
    Settlements (kind=timber_settlement) accept PDF, photo, or
    Excel/CSV: spreadsheets parse server-side (xlsx), the model maps
    ONLY columns and product spellings, and per-load rows collapse to
    per-product period lines (load count, date range, weighted rate)
    in deterministic unit-tested code (lib/timberSettlement.ts);
    PDFs/photos extract collapsed lines directly. The shared review
    card (components/timber/SettlementReview.tsx) shows lines against
    the contract's rates with non-blocking mismatch flags ("settlement
    pays $28.50/ton, contract says $30.00", unit mismatches too),
    editable everything, per-settlement allocation override, and saves
    the settlement + document. Uploading from /timber-sales without
    picking a sale first suggests the matching sale by buyer
    similarity + product overlap (lib/timberMatch.ts suggestSaleId),
    user confirms.
  - RICH SUMMARY PAGES: one consistent template
    (components/summary/Summary.tsx: breadcrumbed header with type
    badge and key figure, static satellite thumbnail with the geometry
    overlaid via lib/staticMap.ts (simplified GeoJSON overlay, tap
    opens /map?focus=<type>:<id>; points show a pin), Details card of
    every populated field, related sections rendering only with
    content, documents/photos, and the type's actions) across
    /fields/[id] (irrigated/dryland split, GIS acres beside the
    tenant's planted-by-practice acres labeled by source, covering
    leases with current-year projected rent, farm activity history,
    documents), /pastures/[id], /wetlands/[id], /parcels/[id] (tax
    statements), /timber/[id] (linked timber sales with the stand's
    ALLOCATED TIMBER INCOME per the allocation method, sale documents,
    and an allocated-to-date total), /roads/[id], plus upgraded
    property (thumbnail, pasture section, irrigated rollup, child rows
    linking to their pages) and asset pages (thumbnail). Map click
    panels carry a prominent "View full page" link
    (detailPagePath in FeaturePanel); /map?focus= accepts every entity
    type.
  - AI RENT UPLOAD (components/payments/RentUpload.tsx on /income and
    every lease's Payments section): check photos and settlement PDFs
    -> /api/extract kind=payment (claude-sonnet-4-6 forced tool:
    document kind, payer, date, total, check number, settlement line
    detail, yields, timber lines, unsure_fields amber). Payer matches
    to tenants via the owner-name normalizer (suggested, never
    assumed), then that tenant's leases, then a proposed allocation
    against OPEN expected payments (lib/paymentMatch.ts, unit-tested:
    exact-amount match first even when another is due sooner, else
    due-date-proximity fill supporting one check split across several
    and partials; overflow becomes an unscheduled remainder). Review
    before save, always: confirming inserts the payment row(s) with
    provenance in the memo ("Uploaded check ..., extracted date",
    check # in method), attaches the source file to the lease's
    documents, and refreshes. A document reading as a timber
    settlement offers routing that lands in the SAME SettlementReview
    card as the sale page's Upload settlement (lines vs contract
    rates, allocation, sale suggested by buyer/products, document
    attached to the sale). Settlement yields/prices show as an
    OPTIONAL cross-check against that lease-year's assumptions,
    changing nothing unless the user acts. No match falls back to
    manual tenant/lease pick or unscheduled, same review screen.
  - /income: PROJECTIONS WITHOUT GENERATION: a lease-year with no
    generated expected payments shows its projected rent computed
    straight from terms + leased acres + that year's assumptions (the
    tenant's prices and yields), for draft and active leases (expired/
    terminated stop projecting); an amber note marks years whose
    Expected includes projections ("will change as prices and yields
    update"). Generating a lease's expected payments replaces its
    projection with the schedule (never summed). lib/income.ts
    projectedLeaseYears + effectiveExpectedEntries, unit-tested
    (projection, schedule-wins, terminated, acre allocation). Year
    selector, bar chart by year (expected gray, received
    kelly, taxes paid dark pine), by-type table with Gross income /
    Property taxes / Net rows, by-property table with taxes and net
    received columns (taxes route statement -> parcel -> property;
    unmatched to Unassigned; expense basis: taxes due = expected expense,
    tax payments = actual). ENTITY FILTERING (2026-08-30, the fix):
    the chip row is MULTI-SELECT (EntityFilterChips, comma-list URL,
    persisted selection) and EVERY number recomputes within the
    selection - allocateToProperties carries per-type splits and
    sumPropertyScope sums the selected properties into YearTotals for
    the by-type table, the chart (per-year allocation when filtering),
    the gov payments line (rows filtered by property), and the tax
    rows; the by-property table groups properties under entity
    subtotal rows (Unassigned income shows only under All entities,
    the rule sumPropertyScope makes explicit with include = null). Property detail pages show allocated income
    with taxes paid and net; the dashboard shows a "Payments needing
    attention" card (past due + due within 60 days).
  - /taxes ("Property Taxes"; the module renamed from "Taxes"
    everywhere in UI text 2026-08-20, routes and tables unchanged):
    year selector; entity filter select
    plus a "by entity" rollup table (statements covered X of Y, due,
    paid, outstanding per entity, amber/red highlights) so "is
    everything this entity owns covered and paid" reads at a glance;
    picking an entity scopes the tiles, missing-statement warnings, and
    statement list to that entity's parcels (statement -> parcel ->
    property -> entity; unmatched statements show under All entities
    only); summary tiles (parcels,
    statements on file X of Y, total due/paid/outstanding); parcels with
    NO statement on file surfaced at the top; unmatched statements with a
    resolve control; statement cards with computed status chips, inline
    payment recording, expandable details (payments, attached document,
    edit/delete); batch payment (select unpaid statements, one date and
    check number, individual tax_payments rows); and the TAX CHANGE
    REPORT (2026-08-30, collapsible section): multi-year per-parcel
    analysis from lib/taxChange.ts - see the Last updated note for the
    full shape (exact decomposition, effective rates, Alabama
    ratio-shift and exemption flags, spikes, presence gaps, PDF
    export via components/taxes/taxReportPdf.ts).
  - /taxes/upload: PDFs and phone photos (JPEG/PNG/WebP), multiple per
    session, each extracted via /api/extract kind=tax. Parcel numbers are
    normalized (case, punctuation, leading zeros) and matched against
    parcels; the review card preselects the match or offers exactly two
    no-match options: create the missing parcel (number, county, property;
    boundary later) or save as unmatched. Due/delinquent dates prefill
    from county defaults with a "remember for this county" checkbox.
    Nothing saves without review; the source file attaches to the
    statement.
  - Dashboard property-tax card once any current-year statement exists:
    X of Y parcels covered and total unpaid, amber within 60 days of the
    nearest delinquent date, red once past it.
  - /import/county (Import from County Records; linked from the import
    page, from map/properties empty states, and since 2026-08-30 from
    the map's Neighbors popup with ?service=&mode=&q=&run=1, which
    preselects the county and mode, seeds the text, and auto-fires the
    search once; plain visits are unchanged): pick a county from
    active registry entries, then search one of three ways. The
    featured mode is "All parcels for an owner" (entity mode): county
    records write the same person or company many different ways
    (THORNTON STUART, THORNTON S R ETUX, THE ALBEMARLE CORPORATION...),
    so this mode searches broad and groups locally. The server picks
    the seed name's most distinctive token (longest surviving token
    after normalization), queries the county for every owner containing
    it (1,000-feature cap with pagination; on overflow it falls back to
    narrower two-token patterns, and if still too common returns a
    clear "add another word" error instead of truncating), and returns
    each owner verbatim plus its normalized form. The client clusters
    the results with token-set similarity (word order ignored,
    single-letter tokens match initials, one-letter typos tolerated in
    long tokens; lib/ownerNames.ts, deterministic, no AI) into owner
    group cards: proposed entity name (most complete variant), parcel
    and acre totals, an inline SVG mini sketch of the group's parcels,
    and a collapsed variant list with per-variant counts and stripped
    noise markers (ETUX, ESTATE, JR) shown as metadata. Corrections are
    one tap each: split a variant out ("Not this owner"), merge groups,
    or exclude individual parcels via checkboxes or map taps. Checked
    groups flow into the same assign-and-import panel below. IMPORTING
    IS A LOOP: a successful import stays on the cached results (no
    county re-query), marks that batch's parcels with an Imported badge
    (unselectable, out of select-all and group toggles; a fully
    imported group's card shows the badge), resets selection, duplicate
    choices, and the assign panel for the next batch, and shows a
    success toast ("Property X created with 6 parcels, 412.7 acres")
    with a View on map link. A "Done, view on map" button appears after
    the first import (zooms to the property when the session touched
    one, otherwise opens the map). Parcels imported this session join
    the duplicate pool for later searches; pre-session parcels keep the
    normal duplicate flagging. On the search map, parcels already in
    the user's records (imported this session or matching an existing
    parcel by normalized number) fill dark pine with a mint outline and
    a small legend, so what remains to import reads at a glance;
    selection still paints kelly on top while resolving duplicates. The
    search map also labels each parcel with its number and has two
    corner toggles (Boundaries, Parcel numbers) to strip the overlay
    down to bare satellite imagery; polygon clicks keep working with
    boundaries hidden. Newly created properties and entities
    join the pickers client-side. The "Held by entity" picker SUGGESTS,
    NEVER AUTO-CREATES: default No entity (an existing property keeps
    its current entity; it is never cleared from here), a known owner
    (confirmed aliases) preselects that existing entity (user choice
    always wins), and "Create new entity..." opens an explicit inline
    form (name, type, notes) prefilled with a cleaned title-case owner
    name via displayOwnerName() in lib/ownerNames.ts (noise stripped,
    trailing THE moved to front, acronyms kept: ALBEMARLE CORPORATION
    THE ETAL prefills as The Albemarle Corporation; unit-tested).
    Importing with an entity selected records the imported groups'
    variants as entity_aliases of that entity; importing with No entity
    records nothing. The entity and property choices stay in sync:
    picking an entity narrows the existing-property dropdown to that
    entity's properties (switching to New property when it has none),
    and picking a property defaults the entity picker to that
    property's owner (a known-entity group suggestion narrows the same
    way). The classic owner-name and parcel-number searches are
    unchanged: results as a synced list + selectable satellite map (row
    click zooms the polygon, polygon click toggles the row), select-all
    with running parcel and acre totals. Parcel-number search is
    FORMAT-TOLERANT (counties format the same number differently:
    Morgan stores 02 04 18 0 000 007.000 where tax statements print
    0204180000007000): the where clause ORs the number as typed, with
    punctuation stripped, and with a wildcard between every character
    so any separator convention matches (buildWhere, unit-tested in
    lib/gisServer.test.ts). All modes share: assign to an
    existing or new property (merge-outline option via
    set_property_boundary_from_parcels, default on), duplicate parcel
    numbers flagged with skip-or-update-geometry per parcel (normalized
    comparison), owner-as-recorded stored in parcel notes verbatim,
    deeded acres and source attribution stored, then lands on the map
    zoomed to the import. All ArcGIS queries go through server-side
    proxy routes (/api/gis/search plus admin layer-info and test):
    CORS-free, where-clause built from registry mappings, outSR=4326,
    resultOffset pagination, f=geojson with Esri JSON +
    @terraformer/arcgis fallback, 200-feature cap in the classic modes
    with a narrow-your-search notice, 15s timeout with a friendly
    error. ACRES HANDLING (counties publish acres attributes
    inconsistently; Colbert returns 0.0 or null on many parcels): the
    proxy nulls any acres attribute that is missing or <= 0 (junk 0
    never displays or saves; deeded_acres stores NULL, never 0) and
    computes computed_acres for every feature with @turf/area
    (geodesic, 1 decimal). The UI prefers real deeded acres and falls
    back to the estimate with an "est." suffix and "Estimated from
    parcel boundary" hint; mixed totals note "incl. estimates";
    post-import the PostGIS generated column stays the source of truth
    (turf agrees within a fraction of a percent). Features the county
    returns without geometry are kept, flagged "no boundary returned",
    and cannot be selected for import. A spatial reference guard
    (lib/geo/spatialRef.ts, unit-tested) detects servers that ignore
    outSR=4326 and return Web Mercator, reprojects to WGS84 before any
    display or save, and console-warns naming the service.
  - The GIS registry admin area (platform admins only; lives in the
    Settings page's Admin section since 2026-08-20, /admin/gis
    redirects there): registry list with status chips and re-verify,
    add-service
    flow (paste layer URL, auto-read fields with guessed mappings,
    dropdown mapping, one-record test query, save as active/untested),
    edit, deactivate, delete. Since 2026-08-30 the test query also
    captures the layer's WGS84 coverage extent (migration 0038):
    add/verify save and Re-verify both write it (a null answer keeps
    the stored one), and rows without one show an amber "no coverage
    extent (re-verify to enable Neighbors)" chip.
  - TENANT FARMING ENTITIES (Part 2, 2026-08-22, migration 0031; the
    partner API's operating-entities section, keyed on entity_id,
    never on the name): the handshake's entities[] is stored on the
    connection (shown on the /farms card as "Entities: A (12 fields),
    B"); every field mapping, planting row, and projected yield keeps
    the field's remote_entity_id/name; marketing prices keep the
    whole-operation rows (remote_entity_id null) beside the by_entity
    rows, upserted by hand against the coalesce unique index. FARM
    DATA: lib/farmRollup.ts Rollup.entityBreakdown (sub-rollups per
    entity, named from the planting else the connection's list else
    "Unnamed entity", an "Unassigned" sub-rollup only when named
    entities exist, per-entity prices on the sub-rollups and
    whole-operation prices on the tenant card) is computed ONLY when a
    connection's plantings span two or more entities; the by-tenant
    cards and the drill-in tenant card render entity sub-rows, the
    field table and the field page gain an Entity column only when a
    row carries one, and the map's field panel says "Operated by X".
    TENANTS: the tenant page's "Farming entity" card links a tenant to
    one entity of one connection (or "whole operation"), with an
    automatic suggestion when every confirmed mapping on the tenant's
    leased land belongs to one entity (leases -> lease_lands ->
    field_mappings). LEASES: lib/tenantData.ts and lib/leasePricing.ts
    prefer the linked entity's price rows on that connection and fall
    back to whole-operation rows, never mixing; the Tenant Data panel
    and the price card label the scope ("X entity price" /
    "whole-operation price"). TENANTS ARE THE FARMING ENTITIES
    (2026-08-22, Stuart's direction): lib/farmSync.ts
    syncTenantsFromEntities runs on every sync: each entity behind a
    share creates a tenants row (farm_connection_id + farm_entity_id,
    notes "From farm data") or links an unlinked tenant with the same
    owner name (normalizeOwnerName); a linked tenant keeps the owner's
    own name and only farm_entity_name refreshes; a pre-entity
    connection links or creates ONE whole-operation tenant
    (farm_entity_id null); nothing is deleted (unit tested with a fake
    client in farmSyncTenants.test.ts). Farm Data BY TENANT is one
    card per (connection, entity) named from the tenants row, keys
    conn:<id>|ent:<entity> (drill-in ?connection=&tenantEntity=), plus
    a no-entity card per connection for plantings without one;
    entityBreakdown is gone (the tenant card IS the entity). The lease
    Tenant Data panel restricts its farm data to the tenant's entity
    when linked ("Tenant data for X (from Y)"), the lease form lists
    farm-data tenants first with "(farm data)", tenant pages carry a
    "From farm data" chip, and Refresh now reports tenants created or
    linked. Unit tested (rollup per entity card, entity vs
    operation price selection, pre-entity data unchanged). A
    pre-entity farm API leaves every new column null and nothing new
    renders.
  - MAPPING CHANGES (2026-08-22, migration 0032). (1) DISTINCT PER-SHAPE
    AREA WHILE DRAWING: lib/geo/drawArea.ts (unit tested)
    drawAreaReadout(features, completedIds) reads mapbox-gl-draw's
    features against the session's completed ids and returns the
    ACTIVE shape's acres (the in-progress polygon once it has three
    distinct vertices), each completed area's acres, and a total; the
    map listens to draw.render/update/selectionchange/delete during a
    boundary session and shows a pointer-events-none chip ("Drawing: X
    acres" or "Tap to start the next area", then "Area 1: Y acres,
    Area 2: Z acres", and a bold "Total: T acres" ONLY with more than
    one shape), plus an "Area n · Y ac" symbol at each completed area's
    label point (draw-area-labels source, removed when the session
    ends); the save form reads "Total of N areas: X acres (exact acres
    computed on save)" when N > 1, else "About X acres". Nothing is
    ever conflated: the active shape's figure never includes completed
    shapes. (2) "PASTURE/GRASSLAND": display relabel only (stored
    value 'pasture', table pastures, and set_geometry branch
    unchanged) through lib/landLabels.ts LAND_TYPE_LABELS (singular /
    plural per land type, unit tested; FeaturePanel TYPE_LABEL and the
    print labels read from it), the draw picker ("Grazing ground, hay,
    grassland"), LayerToggle ("Pastures/Grassland"), legends, pages,
    documents labels, import options, the Ask schema note, and the
    help topics. (3) CEMETERIES: a land-use category (table cemeteries,
    property_id required, name, notes, geom Point | MultiPoint |
    Polygon | MultiPolygon with generated acres for polygons, view
    cemeteries_geo geom_geojson, RLS, documents entity_type
    'cemetery'): picker "Cemetery" with Draw the plot or Drop a pin
    (crosshair place mode), stone violet fill #c4b5fd / outline
    #6d28d9 with a "C" circle marker for pins and a center marker for
    polygons so small plots stay findable, its own layer toggle,
    legend row, print layers and label, summary page
    /cemeteries/[id] ("Marked by a pin" when no polygon), a Cemeteries
    section on the property page, documents, import option, Ask
    schema. (4) MAINTENANCE ISSUES: their own layer set, not a land
    type (table maintenance_issues: property_id and field_id nullable
    (set from the spot), issue_type wash | sinkhole | broken_terrace |
    road_washout | other, label (required for other), notes, severity
    low | medium | high, status open | resolved with resolved_at, geom
    Point | Line | Polygon (+Multi), generated acres, created_by, view
    maintenance_issues_geo, RLS; set_geometry 'maintenance_issue').
    lib/maintenance.ts (unit tested): ISSUE_TYPES and labels,
    SEVERITY_LABELS, colors by status and severity (open amber
    #f59e0b / #b45309, high severity red #dc2626 / #991b1b, resolved
    gray #9ca3af dimmed), issueGeometryKind point | line | area,
    toggleStatus (stamps or clears resolved_at), issueValid,
    groupOpenIssues (property, then field, severity first). Map: a
    separated amber "Needs attention" group at the bottom of the draw
    picker leads to the five types, then Pin / Line / Area (the natural
    shape highlighted: sinkhole pin, terrace line, wash area);
    NewIssueDialog (type preselected, label, severity buttons, notes,
    property suggested from location); issue layers drawn on top
    (fill, outline, dashed line, "!" circle marker, name), a separate
    "Maintenance issues" layer toggle (default on) independent of land
    use; FeaturePanel shows "Needs attention", status and severity
    chips, type, marked as, area, created and resolved dates, Mark
    resolved / Reopen, Move pin / Edit line / Edit boundary, Delete.
    /maintenance ("Maintenance" in the nav after Assets): open issues
    grouped by property then field with severity chips, Mark resolved,
    Map links (?focus=maintenance_issue:<id>), property filter, a
    collapsed Resolved section. Print: maintenance flag (on when any
    open issue is in frame), legend rows Open issue / High severity
    issue / Resolved issue, and a "Maintenance issues" text block of
    the open issues in frame beside the legend (overflowing to a
    second page). Scoping: org RLS like every land table (role-blind
    by design, as the rest of the map). Help: map.md and drawing.md
    updated, new maintenance.md.
  - FARM DATA IS DATA FIRST: the Farm Data nav item lands on
    /farm-activity; with no connections yet it redirects to /farms so
    the share-code entry stays front and center. The activity page
    carries a connection-health strip (status dot, label, last synced,
    a gear "Manage connections" link), loud error banners when a
    connection is not active, and a Tenant prices card (per-crop price
    with PROJECTED/FINAL badge) when the scope is shared.
  - /farms ("Farm connections", the management area): enter a farmer's
    one-time share code to
    connect; connections list with status chips (active / error with the
    plain-language last_error / Ended by farmer), last synced time,
    Refresh now, links to field mapping and farm activity, Disconnect.
  - /farms/[id]/mapping: every remote field with its farm-side name,
    farm, and acres; a dropdown maps it to a local field, a whole
    property, or Ignore. Suggested matches show a one-click Confirm
    match; "Check for new shared fields" re-syncs.
  - /farm-activity (FARM DATA, summary band added 2026-08-21): filters
    (year, entity incl. "No entity" = none, connection, property) in
    the URL, a connection-health strip, and three levels. SUMMARY
    (no entity / connection / property filter): "By entity" and "By
    tenant" card grids from lib/farmRollup.ts (pure, unit tested in
    farmRollup.test.ts: rollups(input) -> byEntity with a "No entity"
    bucket for properties without entity_id and byTenant named
    operation_name || label with unmappedAcres; each Rollup carries
    plantedAcres, harvestedAcres, plantings, cropMix sorted desc,
    yieldByCrop (ACTUAL = production / harvested acres over
    harvest-COMPLETE rows ONLY, migration 0033, with
    completeAcres/cropAcres for the "X of Y ac complete" note; with no
    complete field, PROJECTED from farm_projected_yields weighted by
    planted acres, else null),
    prices for crops in the mix labeled by tenant, sharedYields /
    sharedPrices, propertyCount, connectionIds; propertyRollups(input,
    { entityId | connectionId }) and scopedRollup for the drill-in).
    A card: name, acres in crops, crop-mix stacked bar (cropColor)
    plus text, harvest progress bar "x of y acres harvested"
    (harvest-COMPLETE acres only, migration 0033), yield
    chips (actual / projected; a partial-season actual adds "X of Y ac
    complete" and aggregates only complete fields) or quiet "Yields
    not shared", price
    chips with PROJECTED / FINAL badge or "Prices not shared"; the
    whole card links to ?entity=<id> or ?connection=<id>. With at
    most one entity bucket and one connection the two sections
    collapse to ONE card ("Farmed by <tenant>" subtitle). DRILL-IN
    level 1 (entity or connection filter): breadcrumb Farm Data /
    name, the scoped card, then Properties rows (acres, crop mix,
    harvest, yield and price chips) each linking with &property=;
    level 2 (property too): three-level breadcrumb, the property's
    card, the field table for that property. The existing field-level
    table (grouped by property: field, crop with varieties, planted
    acres, planting date, Growing / Harvesting / Harvested chip, actual
    yield per acre on complete fields or the PROJECTED yield labeled on
    the rest, or "Not shared") stays beneath every level, scoped by the same
    filters, and the totals line matches the cards by construction
    (same rows summed). Tenant prices card only at the summary level
    with more than one connection. Unmapped plantings count on the
    tenant card only. Scope-off values never render as zero.
  - Map: a "By entity" toggle (appears when more than one entity exists)
    recolors property outlines by holding entity with a small legend
    (subtle distinct colors from lib/entities.ts ENTITY_COLORS, chosen
    to read over satellite and avoid kelly = fields; "No entity" stays
    white), and the property click panel shows the holding entity. A
    Crops toggle (appears once farm data exists) recolors mapped
    fields by current-year crop with a legend (corn yellow, cotton white,
    soybeans kelly, wheat amber, canola light green, other purple; chosen
    to read over satellite imagery). The field/property click panel gains
    a Farm activity section: crop, varieties, planted date, harvest
    status (Growing / Harvesting / Harvested), actual yield when
    complete and shared, else the projected yield labeled.
  - Dashboard: harvest progress card during harvest (harvest-complete
    acres of acres planted with a progress bar plus "N ac being
    harvested" when fields are mid-harvest, linking to /farm-activity).
  - /leases/[id]: the Tenant Data panel (described under lease price
    methods above) shows per-crop planted acres, yields (PROJECTED or
    ACTUAL), and prices (PROJECTED or FINAL) from connected farm data
    for the leased land, with Use buttons that fill the assumption
    rows amber; the user still reviews and saves.

## Conventions

- Brand: kelly green #39b54a primary, dark green #14532d accents/dark
  surfaces. Tailwind theme colors kelly-50/100/500/600/700 and
  pine-700/800/900. Logo files in public/brand/ are used as-is, never
  recolored.
- No em dashes anywhere in UI text or generated documents.
- The fields land type is ALWAYS "Ag Fields" / "ag field" in UI text;
  database identifiers stay fields. Pastures are a separate land type.
- Easements are "easements" in UI text (never "utility easements");
  the map styles them by category, panels and pages show the exact
  type. Severed mineral rights are not an easement (future
  encumbrances area).
- Drawing is pick-first: the user chooses what they are drawing, then
  the tool, draft color, and save form follow. Parametric shapes
  (pivot coverage, circle footprints) are edited through their editor,
  never by vertices.
- Numbers with commas; acres to 1 decimal (lib/format.ts formatAcres);
  dollars with commas and 2 decimals (formatDollars).
- Every future AI extraction must be shown for user review before saving.
  AI document CLASSIFICATION is a suggestion chip the user accepts or
  overrides; a document never gets a type other than 'other' without
  that confirmation.
- The assistant path (/api/data-assistant, lib/assistantTools.ts,
  lib/assistantSql.ts, assistant_query) NEVER uses the service-role
  client; RLS on the session client is the tenant isolation guarantee.
  Public-data caches (RMA, PLSS, FSA benchmark) are the only
  service-role writers besides the farm sync cron.
- Government payment figures are estimates keyed to the program year
  and attributed to the payment year (October of the following year);
  the +1 lives in one place (lib/gov/govPayments.ts). No producer
  payment limits.
- Help content: every nav route needs a topic in docs/help and no
  topic may contain an em dash; scripts/build-help.mjs fails the build
  otherwise. Run `npm run help:build` after editing docs/help (prebuild
  does it automatically) and commit the generated module.
- PROJECT_SUMMARY.md is regenerated at the end of every phase.

## Build phases

- Phase 1 (DONE): foundation + GIS core, described above.
- Phase 2 (DONE): timber stands, roads, and fixed assets with detail
  pages, photos, and document attachments, described above.
- Phase 3 (DONE): tenants, agricultural and hunting leases with AI term
  extraction, expected/actual payment tracking, timber sale contracts
  with settlements, and income views, described above.
- Phase 4 (DONE): property taxes (statement uploads with AI extraction
  and parcel matching, all-parcels completeness check, payments including
  batch, expense rollups into net income views), described above.
- Phase 5 (DONE): county GIS parcel import (platform-admin service
  registry, server-side ArcGIS proxy, search/preview/select/import flow
  with merged property outlines and deeded acres), described above.
- Phase 6 (DONE): read-only partner API integration with the Turnrow farm
  software. Farmer creates a one-time share code in the farm software
  (grain-tracker repo, /settings/shares) choosing whether to include
  yields; the landowner redeems it under Farm Data. Explicit field
  mapping (no geometry crosses the API), 6-hour cron sync + manual
  refresh, Crops map layer, Farm activity page, dashboard harvest card,
  crop share yield prefill from actuals. Described above.
- 2026-09-08 (DONE): live county identifier lookup for property tax
  matching, registry identifier field mappings (migration 0042),
  per-county and per-parcel identifier refresh, the 2026 Colbert
  fixture. Described in the header paragraph.
- Post-Phase 6 (DONE): owner entity matching in the county import
  (migration 0007). Entity search mode groups all of an owner's parcels
  across name variants, user-correctable grouping, confirmed groupings
  remembered as owner entities + aliases. Described above.
- Post-Phase 6b (DONE): five more Alabama counties in the GIS registry
  (migration 0008: Morgan, Lauderdale, Limestone, Madison, Franklin, all
  live-verified) and the entity level above properties (migration 0009:
  entities unified with owner matching, properties.entity_id,
  restructuring tools for moving children between properties, entity
  views across properties/income/taxes/dashboard/map). Described above.
- Post-Phase 6c (DONE, 2026-08-17): lease price methods (migration 0012:
  tenant average, RMA benchmark, custom recipes); map drawing polish
  (timber stand per-type colors + legend, multi-area save-form
  persistence, two-level draw cancel); parametric pivot coverage
  circles (panel editor + Add menu entry); the Tenant Data panel with
  strict crop matching, multi-crop assumption years, no-silent-
  overwrite fills, provenance tags, and the cents-per-lb fill
  boundary; income projections computed straight from lease
  assumptions (no Generate step needed, projection note, deletable
  expected payments). Described above.
- Post-Phase 6d (DONE, 2026-08-17, migration 0013): real-world pivot
  shapes (composite parametric model: extension zones, skip sectors,
  cutout holes with plantable-vs-watered acres, towable positions,
  custom-shape escape hatch, and the irrigation_lateral asset type);
  timber stand details inline in the boundary save dialog; planted
  pine recolored deep teal; draggable crosshair placement. Described
  above.
- Post-Phase 6e (DONE, 2026-08-17, migration 0014): "Ag Fields" rename
  everywhere in UI; pastures as a minimal land type; rich summary
  pages for property/parcel/ag field/pasture/timber stand/road/asset
  with static map thumbnails and View-full-page links from the map;
  AI rent upload (checks and settlements to reviewed payment rows,
  timber settlement routing, assumption cross-checks);
  irrigated/dryland acres end to end (PostGIS derivation + practice-
  split tenant data and assumptions; ACTUAL yields stay blended until
  the farm-side /production payload carries a practice breakout); Farm
  Data page restructured data-first with connections tucked into a
  management area. Described above.
- Post-Phase 6f (DONE, 2026-08-17, migration 0015): pivot editor
  simplified to circle/sector + manual add/subtract polygons (advanced
  zone/towable/custom-shape tools and the lateral type removed after a
  DB check found zero usage; one existing cutout carried over
  unchanged); wetlands as a minimal open-wetland land type in steel
  blue; the header brand lockup (small-caps Landowner wordmark, not a
  nav item); parcels layer defaulting off with per-browser persisted
  layer toggles. Described above.
- Post-Phase 6g (DONE, 2026-08-17, migration 0016): the map Print
  button (WYSIWYG framed Letter PDFs with per-layer/label control,
  legend, scale bar, north indicator, brand lockup, attribution,
  client-side via jsPDF at print resolution) and the utility easements
  layer (then line+width corridors; became polygons in 0017).
  Described above.
- Post-Phase 6h (DONE, 2026-08-20, migrations 0017 + 0018): utility
  easements became polygon boundaries drawn like every land type
  (line-to-polygon buffer conversion, 50 ft default for missing
  widths); one Settings page (Members + platform-admin GIS registry +
  Sign out) collapsing three nav items; the map became the landing
  page and first nav item; logo-only working banner; Taxes renamed
  Property Taxes; timber sale contracts and logger settlements with
  AI extraction (Southeast product classes, $/ton and $/MBF with log
  scales, harvest types, delivered-net flag, stand allocation
  by-acres/manual/none with per-settlement overrides, contract upload
  with stand-link suggestions, settlement upload from PDF/photo/
  Excel/CSV with deterministic per-load collapse and non-blocking
  rate mismatch flags, unmatched-sale suggestion, last-thinning
  offer, allocated income on stand pages, rent-upload timber routing
  into the same review); and print item exclusions (tap-to-toggle
  ghosting, property chips, Choose items drawer, per-session).
  Described above.
- Post-Phase 6i (DONE, 2026-08-20, migration 0019): utility easements
  became EASEMENTS (table renamed, data kept): 14 types in five style
  categories, relationship (burdens/benefits this property),
  expiration date, informational width, flowage elevation,
  conservation program/restrictions, line OR polygon geometry with
  computed length or acres, category styling shared between the live
  map and the PDF (conservation hatch checked against mixed timber,
  railroad ties, flowage fill), category legends; PICK-FIRST DRAWING
  (Add > Draw > type picker, easement line/area sub-pick, draft drawn
  in the type's color, save form preset with inline fields, session
  type fixed); and ASSET PLACEMENT as Pin, Draw outline, or Circle
  (parametric center + diameter in details, grain bin diameter_ft
  synced two ways with the asset form, letter markers at footprint
  centroids, footprint sq ft / acres in the panel). Unit tests for
  the easement catalog and migration and for circle geometry/sync.
  Described above.
- Post-Phase 6j (DONE, 2026-08-20, migrations 0020 + 0021 + 0022):
  DOCUMENT VAULT (29-type taxonomy in eight groups since 0039, a Documents nav
  page with filters, search, and upload, AI classification as a
  confirm-or-override chip, per-type scans with amber review stored
  on the document, a bulk re-type backfill, and PLOT BOUNDARY FROM A
  DOCUMENT: PLSS aliquot resolution against the live-verified BLM
  CadNSDI service with a global section cache and bilinear quarter
  subdivision, and a metes-and-bounds traverse plotter with closure
  error, compass-rule force close, and map georeferencing by pinned
  point of beginning plus rotation, both ending in a plotted-vs-
  current-vs-deeded preview and an explicit new-or-replace save);
  GOVERNMENT PAYMENTS (FSA farms, property links with allocation,
  base acres and elections, global OBBBA program parameters and price
  data seeded and admin-editable, NASS MYA blends and the FSA
  benchmark workbook cache, PLC and ARC-CO engines ported from the
  farm software, payment-year attribution, a Government Payments page
  with methodology, property and entity cards, and the
  gov_payment_share_pct lease term feeding a Government payments
  income line); the ASK data assistant (curated tools over the same
  engines plus a read-only SECURITY INVOKER SQL seam with whole-word
  write rejection, read-only transaction, timeout, and row cap; RLS
  is the isolation guarantee; per-user hourly limits); and the HELP
  CENTER (26 how-to topics compiled at build time, /help, the "?"
  drawer with the current page's topic, search, a no-data how-to
  chat, and Contact support through Resend). Unit tests for the
  taxonomy, traverse, aliquot, PLSS where builder, NASS parsing, FSA
  workbook parsing, program config, PLC/ARC-CO engines, projection,
  income government line, SQL guard, tool schemas, and help routing.
  Described above.

- Post-Phase 6m (DONE, 2026-08-21, migration 0028): DOCUMENTS
  OVERHAUL (pattern titles from one tested generator shared by the
  AI prompt, the intake, and a one-time title review; inline rename;
  a document page per file with in-place editing, rescan with a new
  type, evidence-preserving property edits, notes, replace file with
  kept versions, delete, follow-on actions, and a pdf.js page
  preview; the Documents page rebuilt as one calm list with search, a
  group rail or chip rows, and an optional Group by) and the FARM
  DATA SUMMARY BAND (rollups by entity and by tenant with crop mix,
  harvest progress, weighted yields, and price chips; drill-in to
  properties and fields with breadcrumbs and URL-synced filters).
  Unit tests for the title generator and the rollup engine. Described
  above.
- Post-Phase 6n (DONE, 2026-08-21, migration 0029): DESCRIPTION
  MATCHING SECOND PASS (every PLSS reference merged from the AI and a
  deterministic read of the verbatim description, tracts unioned, a
  land index of the owner's sections for offline lookup, parcel fit
  against stated acres with the parcel offered as the record, a
  whole-section preselect policy, evidence persisted on the document
  and shown on its page, Retry with a reason when nothing computed,
  learned property aliases fed to the reader and managed on the
  property page), ONE CANONICAL PARCEL NUMBER FORM shared by the tax
  and document matchers, EVERY EXTRACTION BY STORAGE PATH (no client
  posts a file body), and PLOT TARGET DEFAULTS (the document's own
  property, far-target and stated-acres warnings). Unit tests for the
  reference parser, parcel fit and preselect policy, aliases, and the
  parcel canonical form; the DLM deed verified by hand end to end.
  Described above.
- Post-Phase 6o (DONE, 2026-08-21, migration 0030): PROPERTY TAXES
  REBUILT FOR HOW COUNTIES BILL (header + parcel line items,
  reconciliation to the penny, payments at the account level with
  line-derived allocation, single-parcel statements as one-line
  statements, dates from the document), THE UNIVERSAL IDENTIFIER
  SYSTEM (parcel_identifiers with 21 seeded kinds, one normalizer,
  kind-aware then kind-agnostic matching with evidence, SELF-LEARNING
  on every confirmation, county import attribute retention and
  harvesting with admin backfill actions, the entity account
  registry), BATCH UPLOAD WITH SEGMENTATION (page headers grouped by
  county + billing key + year, per-statement extraction of every
  labeled number, handwriting ignored, a statement list to confirm one
  or all), name and description matching as secondary tiers (C/O
  target, two-edit typo tolerance on long words, personal property
  parcel-free), and the fixture regression suite around the three real
  2024 statements. Described above.
- Post-Phase 6p (DONE, 2026-08-22, migration 0031): TENANT FARMING
  ENTITIES from the farm API (entities on the connection, the field's
  entity on mappings, plantings, and projected yields, per-entity
  marketing prices beside whole-operation rows), Farm Data by-tenant
  cards with per-entity sub-rows when a connection spans entities, an
  Entity column on field tables and "Operated by" on the map panel,
  tenants linkable to one farming entity with an automatic suggestion
  from their leased land, and lease Tenant Data prices scoped to the
  tenant's entity when linked, labeled either way. Degrades to nothing
  new against a pre-entity API. Described above.
- Post-Phase 6q (DONE, 2026-08-22, migration 0032): MAPPING CHANGES:
  distinct per-shape area while drawing (active shape, each completed
  area on the map, a separate total), the Pasture/Grassland relabel
  through one land-label registry, Cemeteries as a mappable category
  (polygon or pin), and the Maintenance issues layer (washes,
  sinkholes, broken terraces, road washouts, other; pin, line, or
  area; severity and open/resolved; warning colors; the Maintenance
  to-do page; print section). Unit tests for the draw-area readout,
  the relabel, and the issue model. Described above.
