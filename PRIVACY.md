# Privacy Policy — Digest Unsubscriber

**Effective date:** December 27, 2026
**Developer:** Jeremy Peters
**Contact:** valleycrook17@gmail.com

Digest Unsubscriber is a Gmail add-on that helps you opt out from the senders
of physical mail shown inside USPS Informed Delivery daily digest emails.
This policy explains what the add-on does with your information.

Digest Unsubscriber is not affiliated with or endorsed by USPS.

## What the add-on does

When you open a USPS Informed Delivery daily digest email in Gmail, the
add-on reads that digest and shows you its senders, so you can ask a sender
to stop mailing you.
It never offers to unsubscribe you from USPS Informed Delivery itself.

## Permissions the add-on requests

The add-on requests these six permissions, and uses each one only as
described in this policy:

- **Run as a Gmail add-on** — lets the add-on open when you open an email
  in Gmail.
- **View your email messages when the add-on is running** — lets the add-on
  read the digest email you have open, as described in "Information the
  add-on reads" below.
- **Manage drafts and send emails when you interact with the add-on** —
  lets the add-on create opt-out drafts for you to review and send
  yourself. It never sends email on its own.
- **View and manage data associated with the application** — lets the
  add-on store your name, address, Gemini API key, and saved
  email-lookup results in your own account settings, as described in
  "Information the add-on stores" below.
- **Create new files or change existing files that you open with this
  app** — lets the optional scan OCR upload an envelope image to your own
  Google Drive as a temporary document, read it as text, and delete it,
  as described in "Optional scan OCR" below.
- **Connect to an external service** — lets the optional email lookup and
  sender identification call Google's Gemini API, only once your Gemini API
  key, name, and mailing address are all saved, as described in
  "Optional email lookup" below.

## Information the add-on stores

If you choose to enter it, the add-on stores:

- Your name and mailing address, so opt-out drafts can be
  filled in for you.
- Your Gemini API key, only if you choose to set one up for the optional
  email lookup (see below).
- Saved email-lookup results, so a sender you have already looked up
  does not need to be looked up again. A saved result is shown again
  labeled the same way it was first shown: "Found by search, not
  checked".

That information is stored in Google Apps Script UserProperties, inside your
own Google account. It is never sent to any external server, except that
your API key is sent to Google's Gemini API when the add-on calls it (see
below). The add-on tries to remove your saved name and mailing address from any envelope text sent to Gemini first, so they are not part of what is sent.

## Information the add-on reads

When you open a digest email, the add-on reads that email only: the sender
names, mailpiece counts, and the envelope-scan and campaign images attached to it. That content is processed
inside your Google account to build the card you see. It is not shared with
anyone, or stored outside your account. One exception: when a digest opens,
text read from envelope scans is sent to Google's Gemini API to identify the
sender, once your Gemini API key, name, and mailing address are all saved —
the add-on tries to remove your saved name and address from that text first, but it may
include other names on the mail. If any of the three is missing, Gemini is
not called at all.

## Optional scan OCR

When you tap Opt out on a real envelope scan with no return address in
the digest text, the add-on first reads the address off the envelope
image: the image is uploaded to your own Google Drive as a temporary
Google Doc, read as text, and then deleted. The address found is shown
to you on the opt-out card so you can check it before trusting it. When
the digest did not name the sender, the OCR text is also sent to
Google's Gemini API (using your own API key, see below) to identify the
company that sent the envelope — no company names are stored in the
add-on itself. That only happens once your Gemini API key, name, and
mailing address are all saved: the add-on tries to remove your saved name and address from the text first, but it may include other names on the mail. The
same identification also runs when a digest opens, for scans the digest
did not name. The image is never sent to any third-party service. If
the scan cannot be read, the opt-out card says so instead of silently
opening without an address.

## Optional email lookup

When an opt-out card opens, the add-on automatically searches the web
for the company's published contact email. This feature is off unless
you set it up yourself: it needs your own Gemini API key, your name,
and your mailing address — all three saved, from the add-on's ⋮ menu
("Email Lookup" for the key, "Mailing Address" for the name and
address). Gemini is only called once all three are saved; if any of the
three is missing, the add-on does not call Gemini at all. Your key is
stored in your own account settings and is only sent to Google's Gemini
API when the add-on searches for a contact email.

Only the sender name and the return address are sent, and only in that
moment. The search finds a candidate email, the page it is published
on, and an official opt-out page. The add-on never fetches those pages:
every email it finds is shown labeled "Found by search, not checked",
never as if it had been checked, and the source and opt-out pages open
as links. Before the draft button, the add-on tells you to check the
address on the company's site first — the draft includes your name and
home address. When no email is published, only the opt-out page link is
shown. A page is only shown as a link when it is a well-formed address
the search actually returned — otherwise it is left out entirely. A
saved lookup is shown again with the same "Found by search, not
checked" label. Nothing is sent automatically, and no opt-out draft is
created until you tap to use the email that was found.

## What the add-on does not do

- **No external servers.** The add-on makes no calls to any server outside
  Google's services, except for the optional email lookup and sender
  identification above, which call Google's Gemini API with your own key
  and only once your key, name, and address are all saved.
  It never fetches company pages.
- **No sharing.** Your information is not sold, rented, or shared with any
  third party.
- **No ads or tracking.** The add-on contains no advertising and no
  analytics or tracking.
- **No silent sending.** The add-on never sends email on its own. When you
  click to opt out, it creates a draft in your Gmail for you to review and
  send yourself.

## Deleting your information

You can delete the information the add-on stored by uninstalling the add-on
and deleting its associated Apps Script project data, or by emailing
valleycrook17@gmail.com and asking for it to be removed.

## Children's privacy

The add-on is not directed at children under 13, and it does not knowingly
collect information from them.

## Changes to this policy

This policy may be updated from time to time. The effective date at the top
shows when it was last changed. Continued use of the add-on after a change
means you accept the updated policy.

## Contact

Questions about this policy: valleycrook17@gmail.com.
