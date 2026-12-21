# VyapaarFlow

Offline-first retail billing and inventory Android app starter. Built with Expo, React Native, TypeScript, SQLite and a Supabase sync foundation.

## Included in this starter
- Cozy cream + sage-green dashboard
- Local SQLite database and schema initialization
- Product creation and inventory list
- Billing cart with quantity controls, discount, tax and payment mode
- Atomic local sale creation: validates stock, records invoice/items, deducts inventory and queues sync in one transaction
- Customer directory
- Dashboard sales/product/low-stock metrics
- Supabase sync-event foundation
- Minimal Express backend health endpoint
- EAS APK build profile

## Requirements
- Node.js LTS
- Android Studio (optional, for emulator)
- Expo account for cloud APK builds

## Run the Android app
```bash
npm install
npx expo start
```
Scan the QR code with Expo Go or press `a` with an Android emulator running.

## Configure cloud sync
1. Create a Supabase project.
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
3. Run `supabase-schema.sql` in the Supabase SQL editor.
4. Add authentication and shop/user ownership before using with real business data. Do not put the Supabase service-role key in the mobile app.

The current sync queue is a foundation, not a finished conflict-resolution engine. Before production, add authenticated tenant/shop IDs, server-side validation, idempotency, retry/backoff, conflict rules and a full snapshot/bootstrap flow. Multi-device sync should not be enabled for real stores until those safeguards are implemented.

## Build an installable APK
```bash
npm install
npx eas-cli login
npx eas-cli build:configure
npx eas-cli build --platform android --profile preview
```
EAS builds the APK in the cloud and provides an install link when complete. This repository contains the APK build configuration; an APK has not yet been generated because that requires an Expo/EAS account and Android build environment.

## Important MVP limitations
- Product add/list and local billing are implemented.
- Customer add/list is implemented; linking customers to bills is next.
- Invoice PDF/WhatsApp sharing, barcode scanning, edit/delete stock workflows, full reports, authentication and production-grade multi-device sync remain next milestones.
- Use test data only until authentication, backups, security rules and sync conflict handling are completed.

## Invoice PDF

After a sale is saved successfully on the device and stock is deducted, VyapaarFlow generates a printable/shareable PDF invoice using the reference layout supplied for this project. The template includes shop identity, invoice number/date, customer, payment mode, item rows, subtotal, discount, tax/GST line, round-off, grand total, amount in words, bank details, authorization area, terms and thank-you footer.

The default shop identity is deliberately a placeholder (`YOUR SHOP NAME`). Replace `DEFAULT_SHOP` in `src/services/invoice.ts` with the shop profile values, or connect it to the future Shop Settings screen. The GST/tax line is shown only when a tax amount is applied; GSTIN is shown when configured. The current billing form stores customer name only, so customer address and phone are blank placeholders on the PDF until those fields are added to customer management.

## Recent UI and billing updates
- Persistent bottom tab navigation across Home, Products, Billing, Customers, Reports and Settings.
- Billing customer field suggests saved customers; selecting one fills the name and phone. New typed customers are saved when the bill is completed.
- Invoice PDF generation uses the saved shop profile and selected/new customer details.
- Shop Settings stores invoice header, contact, GSTIN, UPI and bank details locally on the device.
- SKU is optional in the product form. An internal generated code is stored to preserve unique database identifiers.
- Opening stock quantity and quantity unit are required for each new product.

Run `npm install` then `npm run typecheck` to validate the project. Build an Android APK with `npx eas-cli build --platform android --profile preview` after configuring your Expo account.


## Bill history (added)
- Search past bills by invoice number or customer name.
- Review customer, date, payment mode, total and item-line count.
- Recreate and share a previous invoice PDF from the saved sale snapshot.
- Product unit is stored on each sale line so historical invoices do not change when a product is edited later.

## Product direction
VyapaarFlow is designed for retailers first. Planned professional modules include supplier and purchase orders, stock receiving, purchase returns, sales returns/credit notes, customer and supplier ledgers, expense tracking, barcode scanning, multi-branch stock, staff roles and audit logs, scheduled backups, and tax-ready exports. Manufacturing/factory workflows (BOM, raw materials, production batches, wastage and finished goods) should be introduced as a separate advanced module rather than cluttering the retail workflow.
