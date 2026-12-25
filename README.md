# Digest Unsubscriber (Gmail Add-on)

> **Review fixes applied Dec 14, 2026** (see REVIEW.md for the full check):
> - Save/Valassis: fixed dead link `save.com/mailing/delivery-options` (404) → `save.com/delivery-options`; the opt-out lasts 5 years.
> - DMAchoice: removed `ethics@ana.net` as the opt-out email — it is the ANA ethics-complaints inbox, not a registration channel. Registration is via dmachoice.org or the mail-in form (PO Box 900, Cos Cob, CT 06807).
> - Sender lookup matched aliases on word boundaries, so `ana` no longer matched `banner` and `save` no longer matched `save the children`. For OCR text it used only distinctive aliases, so `SAVE 20%` no longer matched Save/Valassis and `Giant savings` no longer matched Giant. **Dec 25, 2026: the alias list is gone — Gemini identifies the sender from the OCR text at runtime, and no company data is hardcoded any more.**

A Google Apps Script (`CardService`) Gmail add-on that parses your **USPS Informed Delivery** daily digest emails and helps you opt out from the **senders of the physical mail** shown inside them.

> **Important:** Digest Unsubscriber never offers to unsubscribe you from USPS Informed Delivery itself — the daily digest email is the data source. Everything runs inside your own Apps Script project. The only image processing is the optional on-tap scan OCR, which runs through Google Drive inside your own account. The optional on-tap email lookup calls Google's Gemini API with **your own API key** (see Privacy Policy). Every address it finds is labeled "Found by search, not checked" — the add-on never opens the company's site to verify it, so check it yourself before using it.

## Privacy & Terms

- [Privacy Policy](PRIVACY.md) — what the add-on stores and reads, and what it never does.
- [Terms of Service](TERMS.md) — the terms for using the add-on.

---

## Reality Check & Timing

- There is **no universal unsubscribe API** and **no federal do-not-mail registry** in the U.S.
- Stopping physical marketing mail works in two ways:
  1. **Suppression Registries** (one registration reaches many member companies):
     - **OptOutPrescreen.com** — stops prescreened credit and insurance offers (5 years online, free).
     - **DMAchoice.org** — the ANA Mail Preference Service for prospect marketing mail.
     - **CatalogChoice.org** — free, per-company catalog opt-outs.
  2. **Direct Sender Opt-Outs** — emailing a sender's opt-out contact (via a Gmail draft you review and send yourself), submitting their web form, or entering a company email to draft to.
- **Timing:** Registry requests take several weeks to take effect, catalog opt-outs take up to **90 days**, and mail from companies you already do business with must go to that company directly.
- **Unnamed envelope scans:** When a digest names no sender (scan image only), tap Opt out — the add-on first reads the return address off the envelope image (Drive OCR) and asks Gemini to identify the company from the OCR text (no hardcoded company list — the AI names it at runtime), and the identified name carries into the opt-out and lookup steps. No identification means the add-on asks you for the company name as printed on the envelope instead of using "Envelope Scan #N". If the scan cannot be read, the opt-out card says so instead of silently opening without an address.
- **Current Resident / PRST STD:** Mailpieces marked `"or Current Resident"` or `PRST STD` (bulk Marketing Mail) are badged `JUNK` (with a note that `"or Current Resident"` mail cannot be opted out of). The same check also runs on OCR text from an envelope scan. `Presorted First-Class` pieces are **not** flagged because banks and insurers mail real statements that way.

---

## OAuth Scopes Used

| Scope | Why It Is Needed |
| --- | --- |
| `https://www.googleapis.com/auth/gmail.addons.execute` | Required for Gmail to invoke the add-on's triggers and card actions. |
| `https://www.googleapis.com/auth/gmail.addons.current.message.readonly` | Reads **only** the currently open email (headers, HTML body, and inline scan attachments) while the add-on is open. |
| `https://www.googleapis.com/auth/gmail.addons.current.action.compose` | Creates draft opt-out emails when you click a draft button. The add-on never sends mail silently. |
| `https://www.googleapis.com/auth/script.storage` | Stores your name and mailing address in `PropertiesService.getUserProperties()`. |
| `https://www.googleapis.com/auth/drive.file` | Optional scan OCR only: uploads one envelope-scan image to your own Drive as a temporary Google Doc, reads it as text, and deletes it. Per-file only, non-sensitive. |
| `https://www.googleapis.com/auth/script.external_request` | Optional email lookup only: calls Google's Gemini API (with your own key). It never fetches company pages. Only used when an opt-out card opens for a sender with no known email contact. |

---

## Setup & Testing Steps

### 1. Create the Apps Script Project
1. Go to [script.google.com](https://script.google.com/) and click **New project**.
2. Rename the project to **Digest Unsubscriber**.
3. Open **Project Settings** (gear icon on the left) and check **Show "appsscript.json" manifest file in editor**.
4. Return to the **Editor** (`</>`):
   - Open `appsscript.json`, delete its contents, and paste the `appsscript.json` from this repo.
   - Open `Code.gs`, delete its contents, and paste `Code.gs` from this repo.
5. Click **Save** (`Ctrl+S` / `Cmd+S`).

### 2. Verify Parsing Offline
Before opening Gmail, you can verify HTML parsing without touching any messages or sending anything:
1. In the Apps Script editor toolbar, select `runSampleDigestTest` and click **Run** (accepting the authorization prompt if asked, or just inspect the execution log).
2. View **Execution log** to inspect the parsed `counts`, `mailpieces` (`scan` vs `campaign`, `isJunk`, `senderName`), `droppedCampaignImages`, and `packages`.

### 3. Test Deployment in Gmail (With a Real Digest)
1. In Apps Script, click **Deploy > Test deployments**.
2. Under **Application(s): Gmail**, click **Install**.
3. Open [mail.google.com](https://mail.google.com/) (refresh the tab).
4. In the right-side Gmail add-on panel, click the **Digest Unsubscriber** icon.
5. First open any **non-digest** email — confirm it shows the one-line notice that it only works on USPS Informed Delivery digests.
6. Now open a real USPS Informed Delivery email (from `email.informeddelivery.usps.com`, subject starting with `"Your Daily Digest"`):
   - Click **Authorize access** on first run and grant the 6 permissions.
   - Confirm each mailpiece shows its sender name, **Real Envelope Scan** (with scan image) vs **Advertiser Campaign** (advertiser art dropped), any **JUNK** badges, and packages.
   - Click **Opt out** on a sender to enter your name & mailing address once, and verify it either opens a Gmail **draft** (known contact like AARP or Uline) or shows the return address and lets you enter a company email to draft to.

---

## Publishing to Google Workspace Marketplace

1. **Create & Link a Google Cloud Project**
   - In [console.cloud.google.com](https://console.cloud.google.com/), create a Cloud project (e.g. `digest-unsubscriber`).
   - Enable the **Google Workspace Marketplace SDK** and **Gmail API** (if prompted).
   - Copy the **Project Number** from Cloud Console Dashboard.
   - In Apps Script **Project Settings > Google Cloud Platform (GCP) Project**, click **Change project** and paste the Project Number.

2. **Configure the OAuth Consent Screen**
   - In Cloud Console, go to **Google Auth platform / OAuth consent screen**.
   - Choose **External** (or **Internal** if only for a single Workspace org).
   - Fill in App name (`Digest Unsubscriber`), User support email, Developer contact email, and your Privacy Policy / Homepage URLs.
   - Under **Scopes**, add only the 6 scopes from `appsscript.json`.
   - Submit for Google OAuth verification if publishing publicly (required for external users).

3. **Create a Versioned Deployment**
   - In Apps Script, click **Deploy > New deployment**.
   - Select **Add-on**, enter a version description (e.g., `v1.0.0`), and click **Deploy**.
   - Copy the **Deployment ID** (`Head` cannot be used for Marketplace listings).

4. **Configure the Google Workspace Marketplace Listing**
   - In Cloud Console, open **APIs & Services > Google Workspace Marketplace SDK > App Configuration**.
   - Under **App Integration**, select **Google Workspace Add-on**, choose **Apps Script**, and paste the **Deployment ID**.
   - Under **OAuth Scopes**, ensure the exact 6 scopes match `appsscript.json`.
   - Fill out **Store Listing** (descriptions, screenshots of the add-on on a digest email, icons, support links) and click **Publish**.