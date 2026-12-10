# Barcode scanning (design)

Approved by the user on 2026-12-11. A small change, so this is the short design.

## Why
Packaged food has exact label values. Scanning the barcode should log them faster than a photo, with no AI guess and no Gemini quota used.

## Goals
- **Scan barcode** button on the Log tab, next to Take photo and Choose photo.
- The phone looks the code up in Open Food Facts directly (free, no key). Scanning works even when the Mac is asleep or off.
- The amount defaults to the whole pack, the rule FitTrack already uses for packaged food. Without a pack size it uses 100 g. The result opens in the usual meal editor, where changing grams rescales the item.
- The product is saved to My foods automatically. Scanning it again reuses that food, with no lookup.
- When a product isn't found, or its label data is incomplete or contradictory, a message offers Take photo and Describe as fallbacks.

## Non-goals
- Reading a nutrition label from a photo.
- Adding or editing products in Open Food Facts.
- Paid services of any kind.

## Approaches
1. **Phone calls Open Food Facts directly (picked).** Works without the server, and that server dependency is the failure the user was frustrated by most recently. The cost is a small copy of the label checks on the phone.
2. **Through the FitTrack server.** Reuses `server/src/foodDb.ts` and its cache, but scanning would fail whenever the Mac is asleep.
3. **On-device product database.** Not practical: it's large and goes stale.

## Design
- `mobile/src/lib/barcode.ts` (pure, no React):
  - `productUrl(code)` and `parseProduct(json)`, which return label values or null. These use the same sanity checks as the server's `toLabel`: calories must roughly match the macros at 4/4/9 kcal per gram.
  - `packGrams(quantity)`.
  - `productToItem(label)`, which returns a `MealItem` for one pack (or 100 g).
  - Tested from `server/test/barcode.test.mts`, the same way `hevyText` is tested.
- Lookup: `fetch` with an 8 s timeout and a FitTrack User-Agent, as Open Food Facts asks. Only EAN-13, EAN-8, UPC-A and UPC-E codes are accepted.
- Camera: `expo-camera`'s `CameraView` with barcode scanning, in a full-screen modal with Cancel. Camera permission is asked the first time. The app needs a native rebuild.
- Saved foods: `saveFood`, with the name "Brand Product". A `barcodes` key-value entry maps each code to its food id, so a rescan is instant and works offline. If that food has been deleted, the app looks the code up again.

## Left to the builder
Scanner overlay styling, exact error wording, and whether to pause scanning while a lookup runs (it should, so one scan triggers one lookup).
