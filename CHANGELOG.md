# VyapaarFlow changelog

## 1.1.0 - Bill history and brand update
- Rebranded the Android app from DukaanEase to VyapaarFlow.
- Added a persistent Expo Router bottom tab for Home, Products, Billing, Customers, Bills, Reports and Settings.
- Added bill history with invoice-number and customer-name search.
- Added saved invoice regeneration and Android share-sheet flow for older bills.
- Saved product units on sale lines so regenerated invoices retain the unit captured at sale time.
- Kept the previous SQLite database filename and shop-profile storage key so existing local data is not discarded by the rebrand.

## Professional modules planned
- Supplier directory, purchase orders and goods-received notes.
- Purchase returns, sales returns and credit/debit notes.
- Customer and supplier ledgers with due ageing and payment reminders.
- Expense tracking and cash register closing.
- Barcode scanning, batch/expiry tracking and stock adjustments.
- Multi-branch inventory, employee roles, permissions and audit history.
- Data export, backup/restore and operational reports.
- Optional manufacturing extension for factories: bill of materials, raw materials, production runs, wastage and finished-goods stock.
