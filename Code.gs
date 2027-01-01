/**
 * Digest Unsubscriber — Google Workspace Gmail Add-on (CardService)
 *
 * Helps users opt out from the senders of physical mail shown inside
 * USPS Informed Delivery daily digest emails. Never offers to unsubscribe
 * from USPS Informed Delivery itself.
 *
 * No external servers. Optional on-tap scan OCR uses Google Drive inside
 * your own account (see ocrScanImage_). Optional on-tap email lookup sends
 * the sender name and return address to the Gemini API with Google Search
 * grounding, using your own API key. It never fetches company pages, so
 * every looked-up email is labeled "Found by search, not checked" — never
 * "verified" — and the source and opt-out page addresses are shown as
 * buttons (see lookupCompanyEmail_).
 */

const PROP_KEYS = {
  USER_NAME: 'DU_USER_NAME',
  USER_ADDRESS: 'DU_USER_ADDRESS',
  // Optional email lookup: the user's own Gemini API key (BYOK). Never
  // hard-code a key in this file — not even a personal test key.
  LOOKUP_API_KEY: 'DU_LOOKUP_API_KEY',
  LOOKUP_CACHE_PREFIX: 'DU_LOOKUP_'
};

/**
 * Email lookup model. gemini-3.5-flash-lite: gemini-2.5-flash-lite was retired
 * for new users (Dec 2026). Grounding on Gemini 3+ needs a paid-tier key
 * (billing enabled); the paid tier includes 5,000 free grounded searches/month.
 */
const LOOKUP_MODEL = 'gemini-3.5-flash-lite';
const LOOKUP_GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/' + LOOKUP_MODEL + ':generateContent';

/**
 * Four major suppression/opt-out registries.
 */
const REGISTRIES = [
  {
    name: 'OptOutPrescreen.com',
    url: 'https://www.optoutprescreen.com/',
    description: 'Prescreened credit & insurance offers — 5 years online, permanent by mailed form, free.'
  },
  {
    name: 'DMAchoice.org',
    url: 'https://www.dmachoice.org/',
    description: 'The ANA mail preference service (reduces prospect marketing mail).'
  },
  {
    name: 'CatalogChoice.org',
    url: 'https://www.catalogchoice.org/',
    description: 'Free, per-company catalog opt-outs.'
  },
  {
    name: 'National Do Not Mail List',
    url: 'https://www.directmail.com/mail_preference/',
    description: 'Removes you from lists DirectMail.com resells (online form only; not forwarded to other sources).'
  }
];

/* ==========================================================================
 * ADD-ON TRIGGERS
 * ========================================================================== */

/**
 * Homepage trigger when no message is selected.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.Card}
 */
function onHomepage(e) {
  return buildHomepageCard_();
}

/**
 * Universal action from the add-on's ⋮ menu: opens the Registries card.
 * The registries live here now instead of on the home and digest cards.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleOpenRegistriesCard(e) {
  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Registries')
        .setSubtitle('One registration reaches many senders')
    );
  addRegistriesSection_(card);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(card.build()))
    .build();
}

/**
 * Universal action from the add-on's ⋮ menu: opens the Email Lookup card.
 * The Gemini API key settings live here now instead of on the home card.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleOpenLookupCard(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildLookupCard_()))
    .build();
}

/**
 * Builds the Mailing Address card, opened from the add-on's ⋮ menu.
 * This is just the saved name and address — the section that used to
 * sit at the bottom of the digest card.
 *
 * @return {CardService.Card}
 */
function buildMailingAddressCard_() {
  const profile = getUserProfile_();

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Mailing Address')
        .setSubtitle('Saved once in your Google account')
    );

  const section = CardService.newCardSection();

  if (profile.name && profile.address) {
    // Show the saved address in the same three-line form as the opt-out
    // email (name / street + apartment / city, state ZIP) instead of the
    // raw stored text, so the city always lands on the third line no
    // matter how the address was saved.
    section.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('Saved Mailing Info (stored locally in your Google account)')
        .setText(escapeHtml_(formatMailingAddress_(profile.name, profile.address)))
        .setWrapText(true)
    );
  } else {
    section.addWidget(
      CardService.newTextParagraph().setText(
        'No mailing info saved yet. You will be asked once when you click Opt out.'
      )
    );
  }

  section.addWidget(
    CardService.newTextButton()
      .setText(profile.name ? 'Edit Name & Address' : 'Set Name & Address')
      .setOnClickAction(
        CardService.newAction()
          .setFunctionName('handleOpenEditProfile')
      )
  );

  card.addSection(section);
  return card.build();
}

/**
 * Universal action from the add-on's ⋮ menu: opens the Mailing Address card.
 * The saved name and address live here now instead of at the bottom of
 * the digest card.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleOpenMailingAddressCard(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildMailingAddressCard_()))
    .build();
}

/**
 * Gmail contextual trigger fired when a message is opened.
 * Activates digest parsing only for USPS Informed Delivery daily digest emails.
 *
 * @param {Object} e Apps Script Gmail event object.
 * @return {CardService.Card[]}
 */
/**
 * OCRs and identifies the digest's unnamed scans so the card can show
 * their names (and their mail class) without waiting for an Opt out
 * tap. Most digests never name a real scan — their HTML has no FROM
 * heading for one — so the name, the return address, and the indicia
 * live only in the envelope image. But a campaign FROM heading can name
 * one (Dec 18, 2026: "Capital One" over its real scan), so a named scan
 * with no class yet is OCR'd too — OCR only, no Gemini call, since the
 * name is already known — so its class lands the same way. Each scan
 * runs once and caches for 6 hours (see ocrScanByFilename_), so repeat
 * opens are free; without a Gemini key the name stays blank but the
 * return address and class still land. At most 5 scans per open, so a
 * big digest cannot stall the card render. Best-effort per scan: a
 * failed run just leaves that piece unnamed or unclassed.
 *
 * @param {string} messageId
 * @param {Object} digestData
 */
function identifyUnnamedScans_(messageId, digestData) {
  const pieces = (digestData && digestData.mailpieces) || [];
  let attempted = 0;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (!piece.isRealScan || !piece.scanFilename) continue;
    // A named scan with a class already needs no read; an unnamed scan
    // always needs one (for the name), and a named scan without a class
    // needs an OCR-only read (no Gemini identify — the name is known).
    if (piece.hasExplicitSender && piece.mailClass) continue;
    if (attempted >= 5) break;
    attempted++;
    try {
      ocrScanByFilename_(messageId, piece.scanFilename, !piece.hasExplicitSender);
    } catch (err) {
      Logger.log('Auto-identify failed for ' + piece.scanFilename + ': ' + err);
    }
  }
}

function onGmailMessageOpen(e) {
  const accessToken = getGmailAccessToken_(e);
  if (accessToken) {
    GmailApp.setCurrentMessageAccessToken(accessToken);
  }

  const messageId = (e && e.gmail && e.gmail.messageId) ||
                    (e && e.messageMetadata && e.messageMetadata.messageId);
  if (!messageId) {
    return [buildNonDigestCard_()];
  }

  const message = GmailApp.getMessageById(messageId);
  const from = message.getFrom() || '';
  const subject = message.getSubject() || '';

  if (!isInformedDeliveryDigest_(from, subject)) {
    return [buildNonDigestCard_()];
  }

  const digestData = parseDigestMessage_(message);

  // Name the unnamed scans now instead of waiting for an Opt out tap:
  // most digests never name a real scan (their HTML has no FROM heading
  // for one — the name is only printed on the envelope image), so
  // without this the card shows no name at all above the scan. A named
  // scan with no class yet is read too (OCR only). Best effort: a failed
  // run just leaves the piece unnamed or unclassed, and it never
  // blocks the card.
  try {
    identifyUnnamedScans_(messageId, digestData);
  } catch (err) {
    Logger.log('Auto-identify unnamed scans failed: ' + err);
  }

  return [
    buildDigestCard_(digestData, {
      messageId: messageId,
      subject: subject,
      from: from
    })
  ];
}

/**
 * Determines whether the open message is a USPS Informed Delivery daily digest.
 *
 * @param {string} from
 * @param {string} subject
 * @return {boolean}
 */
function isInformedDeliveryDigest_(from, subject) {
  const normalizedFrom = String(from || '').toLowerCase();
  const normalizedSubject = String(subject || '').trim().toLowerCase();
  // NOTE: this is an email-domain check, not a URL check — normalizedFrom is
  // the From header, so there is no URL to parse here. CodeQL's
  // js/incomplete-url-substring-sanitization flags any substring check whose
  // literal contains a domain, but that rule is about URLs: a sender domain
  // in a From header cannot be bypassed the way a URL can.
  if (normalizedFrom.indexOf('email.informeddelivery.usps.com') !== -1) return true;
  // A subject alone is not enough: any newsletter can call itself
  // "Your Daily Digest". Without the official From domain, require a
  // USPS / Informed Delivery signal in the From.
  if (normalizedSubject.indexOf('your daily digest') !== 0) return false;
  return normalizedFrom.indexOf('usps') !== -1 ||
    normalizedFrom.indexOf('informed delivery') !== -1;
}

/* ==========================================================================
 * DIGEST PARSING & PARSER TESTS
 * ========================================================================== */

/**
 * Parses a live GmailMessage Informed Delivery digest.
 *
 * @param {GmailApp.GmailMessage} message
 * @return {Object}
 */
function parseDigestMessage_(message) {
  const html = message.getBody() || '';

  let rawContent = '';
  try {
    rawContent = message.getRawContent() || '';
  } catch (err) {
    rawContent = '';
  }

  const cidToFilename = extractCidToFilenameMap_(rawContent);
  const attachments = message.getAttachments({
    includeInlineImages: true,
    includeAttachments: true
  }) || [];

  const attachmentMap = {};
  for (let i = 0; i < attachments.length; i++) {
    const att = attachments[i];
    const filename = att.getName() || '';
    if (!filename) continue;

    const classification = classifyAttachmentFilename_(filename);
    let dataUrl = '';
    if (classification === 'scan') {
      const bytes = att.getBytes();
      // Guard against oversized inline images in CardService (~1.5 MB raw limit)
      if (bytes && bytes.length > 0 && bytes.length <= 1200000) {
        const mimeType = att.getContentType() || 'image/jpeg';
        dataUrl = 'data:' + mimeType + ';base64,' + Utilities.base64Encode(bytes);
      }
    }

    attachmentMap[filename.toLowerCase()] = {
      filename: filename,
      classification: classification,
      dataUrl: dataUrl
    };
  }

  return parseDigestHtml(html, attachmentMap, cidToFilename);
}

/**
 * Test mode entrypoint: takes a pasted sample digest HTML string and returns
 * the parsed mailpieces (sender, scan vs campaign, junk flags, counts),
 * so parsing can be verified without sending anything.
 *
 * @param {string} sampleHtml Raw HTML string from a USPS Informed Delivery digest.
 * @return {Object} Parsed digest structure { counts, mailpieces, droppedCampaignImages }.
 */
function testParseDigestHtml(sampleHtml) {
  if (!sampleHtml || typeof sampleHtml !== 'string') {
    // Run directly from the IDE with no arguments: use the built-in sample
    // digest instead of throwing.
    sampleHtml = getSampleDigestHtml_();
  }
  if (!sampleHtml || typeof sampleHtml !== 'string') {
    throw new Error('testParseDigestHtml requires a non-empty HTML string.');
  }
  return parseDigestHtml(sampleHtml, {}, {});
}

/**
 * Convenience runner for the Apps Script IDE: runs testParseDigestHtml on a
 * realistic built-in sample digest and logs + returns the parsed output.
 *
 * @return {Object}
 */
function runSampleDigestTest() {
  const result = testParseDigestHtml(getSampleDigestHtml_());
  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * True when the text is a bare tracking number, not a sender name: only
 * digits (spaces and dashes ignored), at least 10 of them. An outbound
 * package block in the digest carries a "FROM:" line followed by the
 * tracking-number link, so without this the fallback FROM regex would
 * read the number as a sender and the package would show up as a
 * mailpiece. A real sender name is never a bare run of digits; and if a
 * real mailpiece ever did lose its name this way, its scan image still
 * creates the piece (as an unnamed scan), so nothing real is lost.
 *
 * @param {string} text
 * @return {boolean}
 */
function looksLikeTrackingNumber_(text) {
  const digits = String(text || '').replace(/[\s-]/g, '');
  return /^\d{10,}$/.test(digits);
}

/**
 * Core deterministic parser for USPS Informed Delivery digest HTML.
 *
 * Rules:
 * - Sender name comes from FROM: heading (`campaign-from-span-id`) or fallback FROM: label.
 * - Counts in the `total-mailpieces` span.
 * - Separate real envelope scans from ads by filename:
 *   KEEP `<serial>-0NN.jpg` (real scan, e.g. -066, -067, -058, -068; never key on -068);
 *   DROP `mailer-<campaignid>.jpg` and `content-<campaignid>.jpg` (advertiser art).
 * - Mail-class label: the piece's class from detectJunkIndicia_ —
 *   "USPS Marketing Mail" for "PRST STD", "Nonprofit" for a nonprofit
 *   indicia ("Non Profit Org" / "Non-Profit" — nonprofit mail is a
 *   subclass of Marketing Mail), "First-Class Mail", "Priority Mail",
 *   "Priority Mail Express", "USPS Ground Advantage", "Media Mail",
 *   "Library Mail", "Bound Printed Matter", "Parcel Select",
 *   "USPS Connect Local", "Periodicals"; addressing to
 *   "or Current Resident" adds no label. Do NOT flag "Presorted First-Class".
 *
 * @param {string} html
 * @param {Object=} attachmentMap Optional map keyed by lowercase filename.
 * @param {Object=} cidToFilename Optional map keyed by lowercase Content-ID.
 * @return {Object}
 */
function parseDigestHtml(html, attachmentMap, cidToFilename) {
  const attMap = attachmentMap || {};
  const cidMap = cidToFilename || {};

  // Remove <style> and <script> blocks so CSS/JS doesn't pollute text extraction.
  const cleanedHtml = String(html || '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '');

  // 1. Counts
  const totalMailpiecesRaw = extractSpanTextByIdPrefix_(cleanedHtml, 'total-mailpieces');

  // Packages are not tracked at all: no count, no tracking numbers, no
  // Packages section. The digest puts everything package-shaped after
  // the mail section (<!-- END MAIL SECTION --><!-- START PACKAGES
  // SECTION --><div id="packages-section">), so the mail parse stops
  // there: a package shipper's "FROM:" line (e.g. "FROM: ACME
  // UNIFORMS / SUPPLY CO" in the Oct 1, 2026 digest, which has 0
  // mailpieces) must not become a mailpiece. The tracking-number guard
  // below stays as a second line of defence for any FROM-like text
  // that slips through (e.g. an outbound block outside the packages
  // section).
  const packagesAt = cleanedHtml.search(/id=["']packages-section["']/i);
  const mailHtml = packagesAt === -1 ? cleanedHtml : cleanedHtml.slice(0, packagesAt);

  // 3. Collect anchor tokens in document order: FROM headings and mailpiece images
  const tokens = [];

  // 3a. FROM: headings via campaign-from-span-id
  const fromSpanRegex = /<span\b[^>]*id=["']campaign-from-span-id[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi;
  let match;
  const fromIndices = [];
  while ((match = fromSpanRegex.exec(mailHtml)) !== null) {
    const senderText = normalizeWhitespace_(decodeHtmlEntities_(stripHtmlTags_(match[1])));
    if (senderText) {
      fromIndices.push(match.index);
      tokens.push({
        kind: 'from',
        index: match.index,
        endIndex: match.index + match[0].length,
        senderName: senderText
      });
    }
  }

  // Fallback FROM: headings not wrapped in campaign-from-span-id
  const fallbackFromRegex = /(?:^|>|\s)FROM:\s*(?:<[^>]+>\s*)*([^<\r\n]{2,100})/gi;
  while ((match = fallbackFromRegex.exec(mailHtml)) !== null) {
    const nearExisting = fromIndices.some(function (idx) {
      return Math.abs(idx - match.index) < 120;
    });
    if (nearExisting) continue;
    const senderText = normalizeWhitespace_(decodeHtmlEntities_(match[1]));
    if (senderText && !/^from:?$/i.test(senderText) && !looksLikeTrackingNumber_(senderText)) {
      tokens.push({
        kind: 'from',
        index: match.index,
        endIndex: match.index + match[0].length,
        senderName: senderText
      });
    }
  }

  // 3b. Image tokens classified by filename (KEEP <serial>-0NN.jpg, DROP mailer-*/content-*)
  const imgRegex = /<img\b([^>]*)>/gi;
  const droppedCampaignImages = [];
  const matchedAttachmentFilenames = {};

  while ((match = imgRegex.exec(mailHtml)) !== null) {
    const attrs = match[1] || '';
    const src = extractHtmlAttr_(attrs, 'src');
    const alt = decodeHtmlEntities_(extractHtmlAttr_(attrs, 'alt'));
    const title = decodeHtmlEntities_(extractHtmlAttr_(attrs, 'title'));
    const ariaLabel = decodeHtmlEntities_(extractHtmlAttr_(attrs, 'aria-label'));
    const dataFilename = extractHtmlAttr_(attrs, 'data-filename');

    const resolvedFilename = resolveImageFilename_(src, dataFilename, alt, cidMap);
    const classification = classifyAttachmentFilename_(resolvedFilename);

    if (classification === 'scan' || classification === 'campaign') {
      if (resolvedFilename) {
        matchedAttachmentFilenames[resolvedFilename.toLowerCase()] = true;
      }
      if (classification === 'campaign' && resolvedFilename) {
        droppedCampaignImages.push(resolvedFilename);
      }
      tokens.push({
        kind: 'image',
        index: match.index,
        endIndex: match.index + match[0].length,
        filename: resolvedFilename,
        classification: classification,
        metaText: [alt, title, ariaLabel].filter(Boolean).join(' ')
      });
    }
  }

  tokens.sort(function (a, b) {
    return a.index - b.index;
  });

  // 4. Group tokens into individual mailpiece blocks
  const groups = [];
  let current = null;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];

    if (tok.kind === 'from') {
      if (current && (current.senderName || current.hasImage)) {
        groups.push(current);
        current = null;
      }
      if (!current) {
        current = createEmptyGroup_(tok.index);
      }
      current.senderName = tok.senderName;
      current.endIndex = Math.max(current.endIndex, tok.endIndex);
    } else if (tok.kind === 'image') {
      if (!current) {
        current = createEmptyGroup_(tok.index);
      } else if (current.hasImage) {
        const sameCampaign =
          current.type === 'campaign' &&
          tok.classification === 'campaign' &&
          extractCampaignId_(current.rawImageFilenames[0]) &&
          extractCampaignId_(current.rawImageFilenames[0]) === extractCampaignId_(tok.filename);

        const bothCampaignUnderSameFrom =
          current.type === 'campaign' &&
          tok.classification === 'campaign' &&
          current.senderName &&
          (tok.index - current.endIndex) < 2500;

        if (!sameCampaign && !bothCampaignUnderSameFrom) {
          groups.push(current);
          current = createEmptyGroup_(tok.index);
        }
      }

      current.hasImage = true;
      current.endIndex = Math.max(current.endIndex, tok.endIndex);
      if (tok.filename) {
        current.rawImageFilenames.push(tok.filename);
      }
      if (tok.metaText) {
        current.imageMetaTexts.push(tok.metaText);
      }

      if (tok.classification === 'scan') {
        current.type = 'scan';
        current.isRealScan = true;
        current.scanFilename = tok.filename;
      } else if (!current.isRealScan) {
        current.type = 'campaign';
        current.isRealScan = false;
      }
    }
  }
  if (current) {
    groups.push(current);
  }

  // 5. Fallback for live Gmail: include any kept <serial>-0NN.jpg attachments
  // that were not matched via HTML src/cid attributes.
  Object.keys(attMap).forEach(function (key) {
    const att = attMap[key];
    if (att.classification === 'scan' && !matchedAttachmentFilenames[key]) {
      groups.push({
        startIndex: -1,
        endIndex: -1,
        senderName: '',
        hasImage: true,
        type: 'scan',
        isRealScan: true,
        scanFilename: att.filename,
        rawImageFilenames: [att.filename],
        imageMetaTexts: []
      });
    }
  });

  // 6. Enrich each mailpiece with slice metadata (return address, junk indicia, data URL)
  const mailpieces = [];
  let scanCounter = 0;

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    let sliceHtml = '';
    if (g.startIndex >= 0) {
      const prevBoundary = i > 0 && groups[i - 1].endIndex >= 0 ? groups[i - 1].endIndex : Math.max(0, g.startIndex - 400);
      const nextBoundary = (i + 1 < groups.length && groups[i + 1].startIndex >= 0)
        ? groups[i + 1].startIndex
        : Math.min(mailHtml.length, g.endIndex + 800);
      const sliceStart = Math.max(prevBoundary, g.startIndex - 250);
      const sliceEnd = Math.min(nextBoundary, g.endIndex + 800);
      sliceHtml = mailHtml.slice(sliceStart, sliceEnd);
    }

    const sliceText = normalizeWhitespace_(
      decodeHtmlEntities_(stripHtmlTags_(sliceHtml)) + ' ' + g.imageMetaTexts.join(' ')
    );

    if (g.isRealScan) {
      scanCounter += 1;
    }

    const senderName = g.senderName || (g.isRealScan ? 'Envelope Scan #' + scanCounter : 'Advertiser Campaign');
    const junkInfo = detectJunkIndicia_(sliceText);
    const returnAddress = extractReturnAddress_(sliceHtml, sliceText);

    let imageDataUrl = '';
    if (g.isRealScan && g.scanFilename) {
      const attEntry = attMap[g.scanFilename.toLowerCase()];
      if (attEntry && attEntry.dataUrl) {
        imageDataUrl = attEntry.dataUrl;
      }
    }

    mailpieces.push({
      index: i + 1,
      senderName: senderName,
      hasExplicitSender: Boolean(g.senderName),
      type: g.isRealScan ? 'scan' : 'campaign',
      isRealScan: Boolean(g.isRealScan),
      scanFilename: g.isRealScan ? g.scanFilename : '',
      imageDataUrl: imageDataUrl,
      returnAddress: returnAddress,
      isJunk: junkInfo.isJunk,
      isCurrentResident: junkInfo.isCurrentResident,
      isPrstStd: junkInfo.isPrstStd,
      isNonprofit: junkInfo.isNonprofit,
      isPresortedFirstClass: junkInfo.isPresortedFirstClass,
      junkReasons: junkInfo.reasons,
      mailClass: junkInfo.mailClass
    });
  }

  const parsedMailCount = parseInt(totalMailpiecesRaw, 10);

  return {
    counts: {
      mailpieces: isNaN(parsedMailCount) ? mailpieces.length : parsedMailCount
    },
    mailpieces: mailpieces,
    droppedCampaignImages: droppedCampaignImages
  };
}

function createEmptyGroup_(startIndex) {
  return {
    startIndex: startIndex,
    endIndex: startIndex,
    senderName: '',
    hasImage: false,
    type: 'campaign',
    isRealScan: false,
    scanFilename: '',
    rawImageFilenames: [],
    imageMetaTexts: []
  };
}

/**
 * Classifies an attachment or image filename:
 * - KEEP `<serial>-0NN.jpg` (real scan; -000 through -099, never keying on -068).
 * - DROP `mailer-<campaignid>.jpg` and `content-<campaignid>.jpg` (advertiser art).
 * - DROP any filename containing an underscore (advertiser art; real scans are
 *   bare `<serial>-0NN.jpg` and never contain one — idea from
 *   github.com/aneisch/informed-delivery-home-assistant).
 *
 * @param {string} filename
 * @return {'scan'|'campaign'|'other'}
 */
function classifyAttachmentFilename_(filename) {
  const clean = String(filename || '').trim().split(/[\\/]/).pop().split('?')[0];
  if (!clean) return 'other';

  if (/^(?:mailer|content)-.+\.(?:jpe?g|png|gif)$/i.test(clean)) {
    return 'campaign';
  }
  if (clean.indexOf('_') !== -1) {
    return 'campaign';
  }
  if (/^(?!mailer-|content-)[a-z0-9._-]+-0\d{2}\.jpe?g$/i.test(clean)) {
    return 'scan';
  }
  return 'other';
}

/**
 * Extracts campaign ID from `mailer-<id>.jpg` or `content-<id>.jpg`.
 *
 * @param {string} filename
 * @return {string}
 */
function extractCampaignId_(filename) {
  const m = String(filename || '').match(/^(?:mailer|content)-(.+)\.(?:jpe?g|png|gif)$/i);
  return m ? m[1].toLowerCase() : '';
}

/**
 * Resolves an image filename from `src`, `data-filename`, `alt`, or MIME `cid:` map.
 *
 * @param {string} src
 * @param {string} dataFilename
 * @param {string} alt
 * @param {Object} cidMap
 * @return {string}
 */
function resolveImageFilename_(src, dataFilename, alt, cidMap) {
  if (dataFilename && classifyAttachmentFilename_(dataFilename) !== 'other') {
    return dataFilename.trim();
  }

  const rawSrc = String(src || '').trim();
  if (/^cid:/i.test(rawSrc)) {
    const cidKey = rawSrc.replace(/^cid:/i, '').replace(/[<>]/g, '').trim().toLowerCase();
    if (cidMap[cidKey]) {
      return cidMap[cidKey];
    }
    if (classifyAttachmentFilename_(cidKey) !== 'other') {
      return cidKey;
    }
    const bareCid = cidKey.split('@')[0];
    if (classifyAttachmentFilename_(bareCid) !== 'other') {
      return bareCid;
    }
  } else if (rawSrc) {
    const tail = rawSrc.split('?')[0].split('/').pop();
    if (classifyAttachmentFilename_(tail) !== 'other') {
      return tail;
    }
  }

  if (alt && classifyAttachmentFilename_(alt) !== 'other') {
    return alt.trim();
  }
  return '';
}

/**
 * Builds a lowercase Content-ID -> filename map from raw RFC2822 MIME headers.
 *
 * @param {string} rawContent
 * @return {Object}
 */
function extractCidToFilenameMap_(rawContent) {
  const map = {};
  if (!rawContent) return map;

  const partHeaderRegex = /(?:^|\r?\n)--[^\r\n]+\r?\n([\s\S]*?)\r?\n\r?\n/g;
  let m;
  while ((m = partHeaderRegex.exec(rawContent)) !== null) {
    const headers = m[1].replace(/\r?\n[ \t]+/g, ' ');
    const cidMatch = headers.match(/Content-ID:\s*<?([^>\r\n]+)>?/i);
    const fileMatch = headers.match(/(?:filename|name)\s*=\s*"?([^";\r\n]+)"?/i);
    if (cidMatch && fileMatch) {
      const cid = cidMatch[1].trim().toLowerCase();
      const fname = fileMatch[1].trim();
      map[cid] = fname;
      map[cid.split('@')[0]] = fname;
    }
  }
  return map;
}

/**
 * Detects mail-class indicia ("or Current Resident", "PRST STD", and nonprofit
 * indicia) while ensuring Presorted First-Class pieces are NOT flagged.
 * A nonprofit indicia ("Non Profit Org", "Non-Profit") means the piece is
 * Nonprofit mail — nonprofit postage is a Marketing Mail rate. The labels
 * are the mail class, not a junk flag: PRST STD / PRESORTED STANDARD is
 * "USPS Marketing Mail" (DMM 243.3.1.1, formerly Standard Mail), and a
 * nonprofit indicia is "Nonprofit" (DMM 604.5.3.5a). The PRST STD
 * alternative also matches the current DMM marking "PRSRT STD" (DMM
 * 202.3.5) and tolerates Drive OCR reading the D as an O ("PRSRT STO",
 * as on the Dec 26 CVS scan) — but STO only counts directly after
 * PRSRT/PRST, so a stray "STO" elsewhere cannot flag a piece. The
 * permit imprint can also print the class itself — "MARKETING MAIL"
 * (DMM 202.3.5, as on the Jul 6 BlueCross BlueShield scan) — and the
 * MKTG/MKT abbreviations ("PRSRT MKTG", "PRSRT MKT") read the same
 * way. The match needs the
 * ORG or the hyphenated form, so a bare word "nonprofit" in prose does
 * not flag a piece. "or Current Resident" is addressing, not a mail
 * class, so it is detected but adds no label — the note about it lives
 * on the Registries card.
 * First-Class is a class too, not a junk flag: a Presorted First-Class
 * indicia ("PRESORTED FIRST-CLASS", "PRSRT FIRST-CLASS", "PRE-SORTED
 * FIRST CLASS", "FIRST-CLASS MAIL" on a single piece, "Presort First
 * Class" with no -ED, "FIRST CLASS PRESORTED", "First Class U.S.
 * Postage", or "IMI FIRST-CLASS" on an information-based indicia —
 * PC Postage, as on the Dec 26 Amazon scans) reads "First-Class
 * Mail". It is never a reason:
 * First-Class is not marketing mail, so the Presorted First-Class guard
 * still keeps it out of the junk decision. mailClass is the single label
 * the card shows — the junk reasons joined when there are any, else
 * "First-Class Mail", else ''.
 * Two more First-Class readings: "FCM" (USPS's abbreviation in postage
 * evidence, "FCM LETTER" on an IMI block) and a bare "FIRST-CLASS" in
 * the indicia, as on an IMI block where it prints vertically apart from
 * "US POSTAGE" (Dec 31, 2026: AEP Energy scan) — the bare form needs
 * "US POSTAGE" in the text too, so a slogan does not flag. Certified
 * Mail ("CERTIFIED MAIL" banner) is a service on First-Class or
 * Priority Mail, not a class of its own: a certified piece reads its
 * class plus "Certified Mail", e.g. "First-Class Mail; Certified Mail"
 * (Dec 31, 2026: Embrace Dermatology scan, "FCM LETTER").
 * The remaining classes read from their DMM 202.3 basic markings, as
 * labels, never junk reasons: "Priority Mail Express" ("PRIORITY MAIL
 * EXPRESS", 202.3.3.1; "EXPRESS MAIL" is the pre-2013 name),
 * "Priority Mail" ("PRIORITY MAIL", 202.3.3.2), "USPS Ground Advantage"
 * ("USPS GROUND ADVANTAGE", 202.3.6.1), "Parcel Select",
 * "USPS Connect Local", "Bound Printed Matter" ("BOUND PRINTED MATTER"
 * or "BPM", 202.3.7.4), "Media Mail" and "Library Mail" (202.3.7.1),
 * and "Periodicals" ("Periodicals Postage Paid at..." or the word
 * "Periodicals", DMM 207.3.6.2). One piece, one class: the first match
 * wins in that order — "PRIORITY MAIL EXPRESS" contains "PRIORITY
 * MAIL", so Express is checked first. Heavy Printed Matter is a
 * Marketing Mail price (202.3.5.1a.6-7, July 12, 2026), so it reads as
 * its class: "USPS Marketing Mail", and "Nonprofit Heavy Printed
 * Matter" reads "Nonprofit". A Periodicals host can carry an enclosure
 * marking ("First-Class Mail Enclosed", "USPS Marketing Mail Enclosed")
 * for the enclosure, not the host, so those phrases are stripped before
 * the class is read and the host reads as Periodicals. Not covered:
 * Alaska Bypass Service (its DMM 202.3.7.6 marking section was deleted
 * July 2025 and no verified wording for the piece was found) and the
 * international classes (their US markings appear on outbound mail;
 * inbound mail bears foreign postage).
 *
 * @param {string} text
 * @return {Object}
 */
function detectJunkIndicia_(text) {
  const source = String(text || '');
  const isCurrentResident = /\bor\s+current\s+resident\b/i.test(source);
  // A Periodicals host can carry an enclosure marking ("First-Class Mail
  // Enclosed", "USPS Marketing Mail Enclosed") for the enclosure, not
  // the host: run the class detection on the text with those phrases
  // removed, so the host reads as Periodicals, not as the enclosure's
  // class (DMM 207.3.6.2: the Periodicals imprint is "Periodicals
  // Postage Paid at..." or the word "Periodicals").
  const isPeriodicals = /\bPERIODICALS\b/i.test(source);
  const detectionSource = isPeriodicals
    ? source.replace(/\b(?:FIRST[- ]?CLASS|USPS\s+MARKETING)\s+MAIL\s+ENCLOSED\b/gi, '')
    : source;
  const isPrstStd = /\b(?:PRSR?T\s*ST[DO]|PRESORTED\s+STANDARD|STD\s+PRST|MARKETING\s+MAIL|PRSR?T\s+MKTG?)\b/i.test(detectionSource);
  const isNonprofit = /\bNON[\s-]*PROFIT\s+ORG(?:ANIZATION)?\b|\bNON-PROFIT\b/i.test(detectionSource);
  // Heavy Printed Matter is a Marketing Mail price (DMM 202.3.5.1a.6-7,
  // July 12, 2026), so it reads as its class: "USPS Marketing Mail",
  // and "Nonprofit Heavy Printed Matter" reads "Nonprofit".
  const isNonprofitHpm = /\bNON[-\s]?PROFIT\s+(?:HEAVY\s+PRINTED\s+MATTER|HPM)\b/i.test(detectionSource);
  const isHpm = /\bHEAVY\s+PRINTED\s+MATTER\b|\bHPM\b/i.test(detectionSource);
  const isPresortedFirstClass = /\b(?:PRE-?SORT(?:ED)?\s+FIRST[- ]?CLASS|PRSR?T\s+FIRST[- ]?CLASS|IMI\s+FIRST[- ]?CLASS|FIRST[- ]?CLASS\s+(?:MAIL|PRESORTED|U\.?S\.?\s+POSTAGE))\b/i.test(detectionSource);
  // First-Class beyond the presorted indicia: "FCM" is USPS's own
  // abbreviation in postage evidence ("FCM LETTER" on an IMI/PC Postage
  // block), and a bare "FIRST-CLASS" in the indicia — as on an IMI block
  // where it prints vertically, apart from "US POSTAGE" — reads
  // First-Class too. The bare form needs "US POSTAGE" in the text as
  // well, so a "first-class" slogan on other mail does not flag.
  const isFirstClass = isPresortedFirstClass ||
    /\bFCM\b/i.test(detectionSource) ||
    (/\bFIRST[\s-]*CLASS\b/i.test(detectionSource) && /\bU\.?S\.?\s+POSTAGE\b/i.test(detectionSource));
  // Certified Mail is a service on First-Class (or Priority) Mail, not
  // a junk reason: a certified piece is labelled with its class and the
  // service, e.g. "First-Class Mail; Certified Mail".
  const isCertified = /\bCERTIFIED\s+MAIL\b/i.test(detectionSource);
  // The remaining classes, by their DMM 202.3 basic markings:
  // "Priority Mail Express" (3.3.1; "Express Mail" is the pre-2013
  // name), "Priority Mail" (3.3.2), "USPS Ground Advantage" (3.6.1),
  // "Parcel Select", "USPS Connect Local", "Bound Printed Matter"
  // ("BOUND PRINTED MATTER" or "BPM", 3.7.4), "Media Mail" and
  // "Library Mail" (3.7.1). "PARCEL SELECT LIGHTWEIGHT" reads as
  // Parcel Select; "USPS CONNECT LOCAL MAIL" reads as USPS Connect
  // Local; a bare "GROUND ADVANTAGE" reads as USPS Ground Advantage
  // (the "USPS" is often the eagle logo, which OCR does not read).
  const isPriorityMailExpress = /\bPRIORITY\s+MAIL\s+EXPRESS\b|\bEXPRESS\s+MAIL\b/i.test(detectionSource);
  const isPriorityMail = /\bPRIORITY\s+MAIL\b/i.test(detectionSource) && !isPriorityMailExpress;
  const isGroundAdvantage = /\b(?:USPS\s+)?GROUND\s+ADVANTAGE\b/i.test(detectionSource);
  const isMediaMail = /\bMEDIA\s+MAIL\b/i.test(detectionSource);
  const isLibraryMail = /\bLIBRARY\s+MAIL\b/i.test(detectionSource);
  const isBoundPrintedMatter = /\bBOUND\s+PRINTED\s+MATTER\b|\bBPM\b/i.test(detectionSource);
  const isParcelSelect = /\bPARCEL\s+SELECT\b/i.test(detectionSource);
  const isConnectLocal = /\bUSPS\s+CONNECT\s+LOCAL\b/i.test(detectionSource);

  const reasons = [];
  if (isPrstStd && !isPresortedFirstClass) {
    reasons.push('USPS Marketing Mail');
  }
  if ((isNonprofit || isNonprofitHpm) && !isPresortedFirstClass) {
    reasons.push('Nonprofit');
  }
  // One piece, one class: the HPM marking only adds "USPS Marketing Mail"
  // when no other signal already says so — a Nonprofit indicia with a
  // separate HEAVY PRINTED MATTER marking is Nonprofit, and a PRST STD
  // indicia already carries the Marketing label, so neither may push a
  // second one.
  if (isHpm && !isNonprofit && !isNonprofitHpm && !isPrstStd && !isPresortedFirstClass) {
    reasons.push('USPS Marketing Mail');
  }

  const classParts = reasons.slice();
  if (reasons.length === 0) {
    // One piece, one class: first match wins, most specific first.
    // ("PRIORITY MAIL EXPRESS" contains "PRIORITY MAIL", so Express is
    // checked first — and isPriorityMail already excludes it.)
    if (isPriorityMailExpress) classParts.push('Priority Mail Express');
    else if (isPriorityMail) classParts.push('Priority Mail');
    else if (isGroundAdvantage) classParts.push('USPS Ground Advantage');
    else if (isMediaMail) classParts.push('Media Mail');
    else if (isLibraryMail) classParts.push('Library Mail');
    else if (isBoundPrintedMatter) classParts.push('Bound Printed Matter');
    else if (isParcelSelect) classParts.push('Parcel Select');
    else if (isConnectLocal) classParts.push('USPS Connect Local');
    else if (isPeriodicals) classParts.push('Periodicals');
    else if (isFirstClass) classParts.push('First-Class Mail');
  }
  if (isCertified) classParts.push('Certified Mail');
  const mailClass = classParts.join('; ');

  return {
    isJunk: reasons.length > 0,
    isCurrentResident: isCurrentResident,
    isPrstStd: isPrstStd,
    isNonprofit: isNonprofit,
    isPresortedFirstClass: isPresortedFirstClass,
    isCertified: isCertified,
    isPriorityMailExpress: isPriorityMailExpress,
    isPriorityMail: isPriorityMail,
    isGroundAdvantage: isGroundAdvantage,
    isMediaMail: isMediaMail,
    isLibraryMail: isLibraryMail,
    isBoundPrintedMatter: isBoundPrintedMatter,
    isParcelSelect: isParcelSelect,
    isConnectLocal: isConnectLocal,
    isPeriodicals: isPeriodicals,
    reasons: reasons,
    mailClass: mailClass
  };
}

/**
 * Attempts to extract a US return mailing address from a mailpiece HTML slice.
 *
 * @param {string} sliceHtml
 * @param {string} sliceText
 * @return {string}
 */
function extractReturnAddress_(sliceHtml, sliceText) {
  const html = String(sliceHtml || '');
  // The return-address container may nest the same tag type inside
  // itself (<div class="return-address"><div>123 Main St</div>...
  // </div>), so a non-greedy match would stop at the first inner
  // closing tag and truncate the address. Match the container by
  // counting same-type open/close tags from its opening tag.
  const openMatch = html.match(
    /<(span|div|p)[^>]*(?:id|class)=["'][^"']*return-address[^"']*["'][^>]*>/i
  );
  if (openMatch) {
    const tag = openMatch[1].toLowerCase();
    const contentStart = openMatch.index + openMatch[0].length;
    const tagRe = new RegExp('</?' + tag + '(?:\\s[^>]*)?>', 'gi');
    tagRe.lastIndex = contentStart;
    let depth = 1;
    let m = null;
    let contentEnd = -1;
    while ((m = tagRe.exec(html)) !== null) {
      if (m[0].charAt(m[0].length - 2) === '/') continue; // self-closing
      if (m[0].charAt(1) === '/') {
        depth--;
        if (depth === 0) {
          contentEnd = m.index;
          break;
        }
      } else {
        depth++;
      }
    }
    if (contentEnd !== -1) {
      const cleaned = normalizeWhitespace_(decodeHtmlEntities_(stripHtmlTags_(html.slice(contentStart, contentEnd))));
      if (cleaned) return cleaned;
    }
  }

  const addrMatch = String(sliceText || '').match(
    /\b((?:P\.?\s*O\.?\s*Box\s+\d+|\d{1,6}\s+[A-Za-z0-9.'\-\s]{3,45}),?\s+[A-Za-z.\s]{2,30},?\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?)\b/
  );
  return addrMatch ? normalizeWhitespace_(addrMatch[1]) : '';
}

/* ==========================================================================
 * SCAN OCR (OPTIONAL, ON-DEMAND)
 * ==========================================================================
 *
 * Reads the return address off a real envelope scan via Google Drive OCR.
 * One scan at a time, only when the user taps "Read return address from
 * scan". Requires the Advanced Drive service (v3) and the drive.file
 * scope. Nothing leaves Google; the temp Doc is trashed right after.
 */

/**
 * OCRs one envelope-scan attachment and returns its text.
 * Uploads the image to the user's own Drive as a temporary Google Doc,
 * reads it back as plain text, then trashes the temp Doc.
 *
 * @param {Blob} imageBlob The scan image blob (JPEG/PNG from the digest).
 * @return {{text: string, error: string}} OCR text ('' if conversion
 *     produced nothing), plus an error message when the Drive call itself
 *     failed — so a setup problem is reported instead of looking like a
 *     blank scan.
 */
function ocrScanImage_(imageBlob) {
  if (!imageBlob) return { text: '', error: 'No image blob to OCR.' };
  var created = null;
  try {
    created = Drive.Files.create(
      { name: 'digest-unsubscriber-ocr', mimeType: 'application/vnd.google-apps.document' },
      imageBlob,
      { ocrLanguage: 'en', fields: 'id' }
    );
    if (!created || !created.id) return { text: '', error: 'Drive did not return a file for the OCR upload.' };
    var text = readOcrDocText_(created.id);
    return { text: text || '', error: '' };
  } catch (err) {
    Logger.log('OCR failed: ' + err);
    return { text: '', error: String(err) };
  } finally {
    if (created && created.id) {
      try { Drive.Files.remove(created.id); } catch (e) { /* temp Doc already gone */ }
    }
  }
}

/**
 * Reads the OCR text back out of a converted Google Doc.
 *
 * The Advanced Drive service's Files.export cannot be used here: it fails
 * with "Export requires alt=media", and the Advanced Service has no way to
 * send alt=media on that call. DocumentApp is deliberately not used
 * either — opening the Doc that way would pull in the Sensitive
 * `documents` scope. So the read goes through the Drive export endpoint
 * with UrlFetchApp, using the script's own OAuth token; that call is
 * already covered by the script.external_request scope (declared for the
 * email lookup), so no new scope is needed.
 *
 * @param {string} fileId The temp Doc's Drive file ID.
 * @return {string} The Doc's plain-text content.
 */
function readOcrDocText_(fileId) {
  var response = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + fileId +
      '/export?mimeType=text/plain&alt=media',
    {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    }
  );
  if (response.getResponseCode() !== 200) {
    throw new Error('Drive export failed: HTTP ' + response.getResponseCode() +
      ' — ' + String(response.getContentText() || '').substring(0, 200));
  }
  return response.getContentText() || '';
}

/**
 * OCR results live in the per-user cache, not in UserProperties: they are
 * bulky, per-message, and only useful for the current session. CacheService
 * expires entries on its own (6 hours is its maximum); nothing about a
 * scan is kept indefinitely.
 */
const OCR_CACHE_TTL_SECONDS = 21600; // 6 hours (CacheService maximum)

function ocrCacheKey_(messageId, scanFilename) {
  return 'DU_OCR_' + messageId + '_' + String(scanFilename || '').toLowerCase();
}

function getOcrCache_(messageId, scanFilename) {
  try {
    const raw = CacheService.getUserCache().get(ocrCacheKey_(messageId, scanFilename));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Only trust cached results that actually found text; an empty cached
    // result may be a failed run from before Drive OCR was set up.
    if (parsed && parsed.text) {
      parsed.fromCache = true;
      return parsed;
    }
  } catch (err) { /* fall through and re-run */ }
  return null;
}

function setOcrCache_(messageId, scanFilename, result) {
  try {
    CacheService.getUserCache().put(
      ocrCacheKey_(messageId, scanFilename),
      JSON.stringify({
        text: result.text,
        returnAddress: result.returnAddress,
        matchedSender: result.matchedSender || '',
        isJunk: !!result.isJunk,
        isCurrentResident: !!result.isCurrentResident,
        isPrstStd: !!result.isPrstStd,
        isNonprofit: !!result.isNonprofit,
        junkReasons: result.junkReasons || [],
        mailClass: result.mailClass || ''
      }),
      OCR_CACHE_TTL_SECONDS
    );
  } catch (err) {
    // Cache is best-effort; a failure here must not break the OCR tap.
  }
}

/**
 * Reads a cached OCR result for one scan (no Gmail or Drive calls) so the
 * digest card can reuse a confirmed sender match, return address, and
 * junk indicia from an earlier tap in this session.
 *
 * @param {string} messageId
 * @param {string} scanFilename
 * @return {{senderName: string, returnAddress: string, isJunk: boolean,
 *     isCurrentResident: boolean, isPrstStd: boolean, isNonprofit: boolean, junkReasons: string[], mailClass: string}|null}
 */
function getOcrSenderHint_(messageId, scanFilename) {
  if (!messageId || !scanFilename) return null;
  const cached = getOcrCache_(messageId, scanFilename);
  if (!cached) return null;
  // Cache entries written before the mailClass field existed carry no
  // mailClass — derive it from the stored reasons, which is exactly
  // what mailClass is when there are any.
  const mailClass = cached.mailClass ||
    (cached.junkReasons || []).join('; ') || '';
  return {
    senderName: cached.matchedSender || '',
    returnAddress: cached.returnAddress || '',
    isJunk: !!cached.isJunk,
    isCurrentResident: !!cached.isCurrentResident,
    isPrstStd: !!cached.isPrstStd,
    isNonprofit: !!cached.isNonprofit,
    junkReasons: cached.junkReasons || [],
    mailClass: mailClass
  };
}

/**
 * Finds one scan attachment in the open digest by filename and OCRs it.
 * Result is cached (see above) so a second tap / reopen does not re-run
 * the (slow) conversion.
 *
 * @param {string} messageId
 * @param {string} scanFilename e.g. "2119620060-036.jpg"
 * @return {{text: string, returnAddress: string, matchedSender: string,
 *     isJunk: boolean, isCurrentResident: boolean, isPrstStd: boolean, isNonprofit: boolean,
 *     junkReasons: string[], mailClass: string, fromCache: boolean, error: string}}
 */
function ocrScanByFilename_(messageId, scanFilename, identifySender) {
  var cached = getOcrCache_(messageId, scanFilename);
  if (cached) {
    // A return-address fix must land without waiting out the 6-hour
    // cache, the same way a stale name or mail class does below: a
    // sender's P.O. Box paired with the recipient's city corrects to
    // blank on reopen instead of showing the recipient's address as
    // the sender's. Re-derived before the name lookup so a name
    // learned by address uses the corrected address.
    var freshReturn = extractReturnAddressFromOcrText_(cached.text || '');
    if (freshReturn !== (cached.returnAddress || '')) {
      cached.returnAddress = freshReturn;
      setOcrCache_(messageId, scanFilename, cached);
    }
    // A cached run from before the sender was identified: name it now
    // (one Gemini call, then cached) instead of waiting out the 6-hour
    // cache. A cached name the envelope print shortened ("NAVY
    // FEDERAL" for Navy Federal Credit Union) is re-identified the
    // same way, so the full name lands without waiting either.
    var extendedName = cached.matchedSender ? extendSenderNameFromOcrText_(cached.matchedSender, redactOwnDetailsPerLine_(cached.text)) : '';
    if (identifySender && cached.text && (!cached.matchedSender || isShortTokenName_(cached.matchedSender) || isOverlongName_(cached.matchedSender) || nameHasOwnName_(cached.matchedSender) || nameHasSentenceWord_(cached.matchedSender) || isDoubledName_(cached.matchedSender) || extendedName !== cached.matchedSender)) {
      var oldName = cached.matchedSender;
      cached.matchedSender = identifyOcrSender_(cached.text);
      if (!cached.matchedSender) cached.matchedSender = senderNameFromReturnAddress_(cached.text);
      if (!cached.matchedSender) cached.matchedSender = senderNameByAddress_(cached.returnAddress);
      if (cached.matchedSender) {
        cached.matchedSender = extendSenderNameFromOcrText_(cached.matchedSender, redactOwnDetailsPerLine_(cached.text));
        if (nameHasOwnName_(cached.matchedSender)) cached.matchedSender = '';
      }
      if (cached.matchedSender) rememberSenderByAddress_(cached.returnAddress, cached.matchedSender);
      // Re-cache when the name changed, including when a bad cached
      // name ("CPL", a headline read as the name, the recipient's
      // name, or a doubled name) was cleared — otherwise the stale name shows until the
      // 6-hour cache expires.
      if (cached.matchedSender !== oldName) setOcrCache_(messageId, scanFilename, cached);
    }
    // A detector fix must land without waiting out the 6-hour cache:
    // re-derive the mail class from the cached text and re-cache when
    // it changed, the same way a stale name re-identifies above.
    var freshJunk = detectJunkIndicia_(cached.text || '');
    if (freshJunk.mailClass !== (cached.mailClass || '') ||
        (freshJunk.reasons || []).join('; ') !== (cached.junkReasons || []).join('; ')) {
      cached.isJunk = freshJunk.isJunk;
      cached.isCurrentResident = freshJunk.isCurrentResident;
      cached.isPrstStd = freshJunk.isPrstStd;
      cached.isNonprofit = freshJunk.isNonprofit;
      cached.junkReasons = freshJunk.reasons;
      cached.mailClass = freshJunk.mailClass;
      setOcrCache_(messageId, scanFilename, cached);
    }
    return cached;
  }

  var result = { text: '', returnAddress: '', matchedSender: '', isJunk: false, isCurrentResident: false, isPrstStd: false, isNonprofit: false, junkReasons: [], mailClass: '', fromCache: false, error: '' };
  var message = GmailApp.getMessageById(messageId);
  var attachments = message.getAttachments({ includeInlineImages: true, includeAttachments: true }) || [];
  for (var i = 0; i < attachments.length; i++) {
    if (String(attachments[i].getName() || '').toLowerCase() === String(scanFilename || '').toLowerCase()) {
      var ocr = ocrScanImage_(attachments[i].copyBlob());
      result.text = ocr.text;
      result.error = ocr.error;
      break;
    }
  }
  // Reuse the parser's own address pattern on the OCR text, with a
  // noise-tolerant fallback: envelope background print (repeated
  // CONGRATS! on the Capital One scan) lands between the street/PO Box
  // and the city/state/ZIP, so the single-pattern match finds nothing.
  result.returnAddress = extractReturnAddressFromOcrText_(result.text);
  // No directory any more: the sender name comes from Gemini reading
  // the OCR text. The digest never named this sender, so without it
  // the card would fall back to "Envelope Scan #N". A failed or
  // key-less identification just leaves the name blank — the card asks
  // the user for it instead.
  if (identifySender && result.text) {
    result.matchedSender = identifyOcrSender_(result.text);
    // Gemini says "never guess" when the text names no company — a
    // processing center is not a company to it — so the name stays
    // blank even though the return address block names the sender.
    // Fall back to the organization line above the return address on
    // the envelope itself.
    if (!result.matchedSender) result.matchedSender = senderNameFromReturnAddress_(result.text);
    // Same sender, next envelope: its name line may be cut off (the
    // Jul 18 digest's "MAIL PROCESSING CENTER" read as "CPL"), so a
    // name learned from an earlier scan at the same return address
    // fills in when neither Gemini nor the envelope print names it.
    if (!result.matchedSender) result.matchedSender = senderNameByAddress_(result.returnAddress);
    // A name Gemini or the envelope print shortened — "NAVY FEDERAL"
    // for Navy Federal Credit Union — grows back from the full name
    // printed elsewhere on the envelope (the postage indicia).
    if (result.matchedSender) {
      result.matchedSender = extendSenderNameFromOcrText_(result.matchedSender, redactOwnDetailsPerLine_(result.text));
      if (nameHasOwnName_(result.matchedSender)) result.matchedSender = '';
    }
    if (result.matchedSender) rememberSenderByAddress_(result.returnAddress, result.matchedSender);
  }
  // The mail-class check runs on the OCR text too, not just the digest
  // HTML: "or Current Resident", PRST STD, and nonprofit indicia are
  // printed on the envelope.
  var junk = detectJunkIndicia_(result.text);
  result.isJunk = junk.isJunk;
  result.isCurrentResident = junk.isCurrentResident;
  result.isPrstStd = junk.isPrstStd;
  result.isNonprofit = junk.isNonprofit;
  result.junkReasons = junk.reasons;
  result.mailClass = junk.mailClass;
  // Cache only successful runs; a failed run must not poison later taps.
  if (!result.error && result.text) {
    setOcrCache_(messageId, scanFilename, result);
  }
  return result;
}

/**
 * Noise-tolerant return-address extraction for OCR text. Envelope
 * background print (repeated words like CONGRATS! on the Capital One
 * scan) lands between the street/PO Box and the city/state/ZIP, so the
 * parser's single-pattern match either finds nothing or returns an
 * address with the background words inside it. So the parts are found
 * separately first: the sender's P.O. Box (else a street address), then
 * the first city/state/ZIP after it, with the result built from just
 * those two parts. The city/state/ZIP search stops at the next address
 * anchor in reading order: the recipient's street/PO Box starts the
 * delivery block, so a city/state/ZIP after it belongs to the
 * recipient, not the sender. Without that stop, a garbled or missing
 * return-city line lets the search run past it and pair the sender's
 * P.O. Box with the recipient's city. The P.O. Box is preferred because the recipient's
 * street address can appear on the same scan. Candidates are tried in
 * reading order — the return address sits at the top of the envelope —
 * and a street number may be spelled out ("One Main Street"). A candidate
 * that is the user's own saved address is skipped: the return address
 * is the sender's, never the recipient's. When nothing else is found
 * the answer is '' rather than the user's own address. Falls back to the
 * parser's pattern for clean text and for street addresses without a
 * recognized suffix.
 *
 * @param {string} text OCR text from one envelope scan.
 * @return {string} "P.O. Box 12345, Rivertown, OH 43001" style
 *     address, or '' when no address parts are found.
 */
function extractReturnAddressFromOcrText_(text) {
  var clean = String(text || '');
  var own = ownAddressParts_();
  // Every address-shaped anchor in the text: P.O. Boxes first, then
  // street addresses, each in reading order — including a street whose
  // number is spelled out ("One Main Street" has no leading digit, so the
  // old first-match street pattern skipped the return address entirely
  // and fell through to the recipient's address). A P.O. Box is
  // preferred because the recipient's street address can appear on the
  // same scan. A candidate that is the user's own address is skipped,
  // and when nothing else is found the answer is '' rather than the
  // user's own address.
  var anchors = [];
  var m;
  var poBoxRe = /(?:P\.?\s*O\.?\s*Box|P0\.?\s*Box|Post\s+Office\s+Box|P\.?\s*O\.?\s*B\.?|POB|Box)\s+\d+/gi;
  while ((m = poBoxRe.exec(clean)) !== null) {
    var poText = m[0].replace(/\bP0\b/i, 'PO');
    anchors.push({ index: m.index, text: poText });
  }
  var streetRe = /\b(?:\d{1,6}|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\s+[A-Za-z0-9.'\- ]{3,45}?\s+(?:St|Street|Rd|Road|Ave|Avenue|Ln|Lane|Dr|Drive|Blvd|Way|Ct|Court|Pike|Hwy|Highway|Pl|Place|Ter|Terrace|Cir|Circle|Pkwy|Parkway)\b\.?/gi;
  var streetAnchors = [];
  while ((m = streetRe.exec(clean)) !== null) {
    streetAnchors.push({ index: m.index, text: m[0] });
  }
  streetAnchors.sort(function (a, b) { return a.index - b.index; });
  anchors = anchors.concat(streetAnchors);
  anchors.sort(function (a, b) { return a.index - b.index; });
  // P.O. Boxes are the sender address; sort P.O. Boxes ahead of a street
  // that happens to appear first in OCR reading order.
  anchors.sort(function (a, b) {
    var aPo = /^(?:P\.?|PO|Post|P0|POB|Box)\b/i.test(a.text);
    var bPo = /^(?:P\.?|PO|Post|P0|POB|Box)\b/i.test(b.text);
    return (bPo ? 1 : 0) - (aPo ? 1 : 0) || a.index - b.index;
  });
  for (var i = 0; i < anchors.length; i++) {
    var anchorEnd = anchors[i].index + anchors[i].text.length;
    // Stop the city search at the next address anchor in reading
    // order: the recipient's street/PO Box starts the delivery block,
    // and a city/state/ZIP after it is the recipient's, not the
    // sender's. Without this stop a garbled or missing return-city
    // line lets the 240-char window run past it and pair the sender's
    // P.O. Box with the recipient's city.
    var nextAnchor = null;
    for (var j = 0; j < anchors.length; j++) {
      if (anchors[j].index > anchorEnd && (nextAnchor === null || anchors[j].index < nextAnchor)) nextAnchor = anchors[j].index;
    }
    var windowEnd = anchorEnd + 240;
    if (nextAnchor !== null && nextAnchor < windowEnd) windowEnd = nextAnchor;
    var rest = clean.substring(anchorEnd, windowEnd);
    var cityLineMatch = rest.match(/(?:^|[\r\n])([^\r\n]{2,100}?)[,\s]+([A-Z]{2})[,\s]+([0-9OIlS]{5}(?:-[0-9OIlS]{4})?)(?:\b|$)/i);
    if (!cityLineMatch) {
      var sameLine = rest.match(/^([^\r\n]{1,100}?)[,\s]+([A-Z]{2})[,\s]+([0-9OIlS]{5}(?:-[0-9OIlS]{4})?)(?:\b|$)/i);
      cityLineMatch = sameLine;
    }
    if (!cityLineMatch) continue;
    var cityText = String(cityLineMatch[1] || '').trim();
    if (cityText.indexOf('\n') !== -1) cityText = cityText.substring(cityText.lastIndexOf('\n') + 1).trim();
    cityText = cityText.replace(/^.*,\s*/, '').replace(/\b(?:CONGRATS|GRATS|THANKS|SAVE|FREE)[^A-Za-z]*$/i, '').trim();
    var cityWords = cityText.split(/\s+/).filter(Boolean);
    if (cityWords.length > 4) cityText = cityWords.slice(-4).join(' ');
    var zip = normalizeOcrZip_(cityLineMatch[3]);
    if (!zip) continue;
    var addr = normalizeWhitespace_(anchors[i].text) + ', ' + normalizeWhitespace_(cityText) + ', ' + cityLineMatch[2].toUpperCase() + ' ' + zip;
    if (!isOwnAddress_(addr, own)) return addr;
  }
  var fallback = extractReturnAddress_('', text);
  if (fallback && !isOwnAddress_(fallback, own)) return fallback;
  return '';
}

// ZIP codes are common OCR lookalike failures (0/O, 1/I, 5/S).
// Only normalize characters in the five-digit or ZIP+4 field.
function normalizeOcrZip_(zip) {
  var clean = String(zip || '').replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/[Ss]/g, '5');
  return /^\d{5}(?:-\d{4})?$/.test(clean) ? clean : '';
}

// The user's own saved mailing address, as the parts the return-address
// extractor can compare: the leading street number and the ZIP (5-digit
// base, so a ZIP+4 still matches a plain ZIP). Null when nothing is
// saved — then nothing is skipped.
function ownAddressParts_() {
  var saved = '';
  try { saved = getUserProfile_().address || ''; } catch (e) { saved = ''; }
  var numMatch = String(saved).match(/\b(\d{1,6})\b/);
  var zipMatch = String(saved).match(/\b(\d{5})(?:-\d{4})?\b/);
  if (!numMatch || !zipMatch) return null;
  return { number: numMatch[1], zip: zipMatch[1] };
}

// True when a candidate address is the user's own delivery address:
// same ZIP (5-digit base) and same leading street number. The return
// address is the sender's, never the recipient's, so the extractor must
// never return the user's own address as the sender's return address.
// A candidate with no leading number (a P.O. Box, or a spelled-out
// number like "One") is never treated as the user's own on ZIP alone:
// a local sender can share the 5-digit ZIP.
function isOwnAddress_(candidate, own) {
  if (!own) return false;
  var zipMatch = String(candidate || '').match(/\b(\d{5})(?:-\d{4})?\b/);
  if (!zipMatch || zipMatch[1] !== own.zip) return false;
  var numMatch = String(candidate || '').match(/^\s*(\d{1,6})\b/);
  return !!numMatch && numMatch[1] === own.number;
}


/* ==========================================================================
 * EMAIL LOOKUP (GEMINI + VERIFICATION)
 * ========================================================================== */

/**
 * Returns the Gemini API key for email lookup: the user's own key from User
 * Properties first (BYOK), falling back to a production key in Script
 * Properties if one is ever set. Never returns a hard-coded key, and never
 * uses a personal test key.
 *
 * @return {string}
 */
function getLookupApiKey_() {
  const userKey = PropertiesService.getUserProperties().getProperty(PROP_KEYS.LOOKUP_API_KEY) || '';
  if (userKey.trim()) return userKey.trim();
  const scriptKey = PropertiesService.getScriptProperties().getProperty(PROP_KEYS.LOOKUP_API_KEY) || '';
  return scriptKey.trim();
}

// Gemini is only called once the user has saved all three things the
// calls need: their own key, and their name and address. The name and
// address are what the add-on strips from envelope text before sending
// it (see redactOwnDetailsFromOcrText_), so without them saved there
// is nothing safe to send. The gate covers every Gemini call: the
// identify when a digest opens, the identify on Opt out, and the email
// lookup. Without it the add-on still runs Drive OCR, the mail-class
// label read, and the return-address-fallback / remembered-name naming
// — only the Gemini step is skipped, so a scan Gemini alone could name
// stays unnamed until the user taps Opt out (which still identifies on
// demand, once the three are saved).
function geminiCallReady_() {
  const profile = getUserProfile_();
  return !!(getLookupApiKey_() && profile.name && profile.address);
}

function handleSaveLookupKeyClick(e) {
  const formInput = (e && e.formInput) || {};
  const key = String(formInput.lookupApiKey || '').trim();
  if (!key) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Paste your Gemini API key first.'))
      .build();
  }
  PropertiesService.getUserProperties().setProperty(PROP_KEYS.LOOKUP_API_KEY, key);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildLookupCard_()))
    .setNotification(CardService.newNotification().setText('Saved Gemini API key. Email lookup is ready.'))
    .build();
}

function handleClearLookupKeyClick(e) {
  PropertiesService.getUserProperties().deleteProperty(PROP_KEYS.LOOKUP_API_KEY);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildLookupCard_()))
    .setNotification(CardService.newNotification().setText('Cleared saved key.'))
    .build();
}

function handleOpenHomepage(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildHomepageCard_()))
    .build();
}

/**
 * Looks up a company's published contact email: Gemini with Google Search
 * grounding finds a candidate, its source page, and an opt-out page.
 * The add-on never fetches company pages — a versioned deployment can
 * only fetch allowlisted URLs, and no allowlist can cover every
 * company's site. So every looked-up email is labeled "Found by search,
 * not checked", never "verified". The source and opt-out pages are shown
 * as buttons — the manifest's openLinkUrlPrefixes is just the match-all
 * wildcard "*", so any company's page opens. A page is only shown when
 * it is a well-formed https address the search actually cited
 * (usableLookupUrl_); otherwise it is left out entirely, never plain
 * text. The opt-out card tells the user to check the address on the
 * company's site before using it. Found results are cached for 7 days
 * and page-only / not-found results for 24 hours; a saved result is
 * shown again with the same "not checked" label.
 *
 * @param {string} senderName
 * @param {string} returnAddress
 * @return {{status: string, email: string, sourceUrl: string, pageUrl: string, message: string, cached: boolean}}
 *   status: 'found' | 'page_only' | 'not_found' | 'no_key' | 'no_profile' | 'error'
 */
function lookupCompanyEmail_(senderName, returnAddress) {
  if (!String(senderName || '').trim()) {
    return { status: 'not_found', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false };
  }
  const key = lookupCacheKey_(senderName, returnAddress);
  if (key) {
    const cached = getLookupCache_(key);
    if (cached) {
      // A saved lookup is shown again as it was saved: found by
      // search, not checked. An old saved result was written when the
      // add-on still fetched the source page, so its saved status is
      // never treated as a verification — the card labels it the same
      // way as a fresh search result. A saved result also predates URL
      // and email validation: an invalid saved email or unusable saved
      // source falls through to a fresh lookup, and an unusable saved
      // page is dropped. A saved page-only or not-found result has no
      // email to re-validate, so it is returned as-is within its
      // shorter TTL (see getLookupCache_).
      if (cached.status === 'found') {
        const cleanEmail = cleanLookupEmail_(cached.email);
        const cleanSource = usableLookupUrl_(cached.sourceUrl, []);
        if (cleanEmail && cleanSource) {
          cached.email = cleanEmail;
          cached.sourceUrl = cleanSource;
          cached.pageUrl = usableLookupUrl_(cached.pageUrl, []);
          cached.cached = true;
          return cached;
        }
        // Fall through to a fresh lookup below.
      } else if (cached.status === 'page_only') {
        if (cached.pageUrl && usableLookupUrl_(cached.pageUrl, [])) {
          cached.pageUrl = usableLookupUrl_(cached.pageUrl, []);
          cached.cached = true;
          return cached;
        }
        // An unusable saved page falls through to a fresh lookup.
      } else if (cached.status === 'not_found') {
        cached.cached = true;
        return cached;
      }
    }
  }

  const apiKey = getLookupApiKey_();
  if (!apiKey) {
    return { status: 'no_key', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false };
  }

  // The same gate as the identify: no fresh Gemini call without the
  // key, name, and address all saved (see geminiCallReady_). A saved
  // lookup result above needs no call, so it is returned before this.
  const profile = getUserProfile_();
  if (!profile.name || !profile.address) {
    return { status: 'no_profile', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false };
  }

  let candidate;
  try {
    candidate = findCompanyEmailViaGemini_(apiKey, senderName, returnAddress);
  } catch (err) {
    return { status: 'error', email: '', sourceUrl: '', pageUrl: '', message: 'Gemini lookup failed: ' + err.message, cached: false };
  }

  if (candidate && candidate.email && candidate.sourceUrl) {
    const result = { status: 'found', email: candidate.email, sourceUrl: candidate.sourceUrl, pageUrl: candidate.pageUrl || '', upgraded: !!(candidate && candidate.upgraded), message: '', cached: false };
    if (key) setLookupCache_(key, result);
    return result;
  }

  // No email yet — whether the first pass found an opt-out page or
  // nothing at all, the email search has not succeeded, so the second
  // pass runs. A first-pass opt-out page used to short-circuit it:
  // Capital One returned its manage-email-preferences page and the
  // lookup never even tried to find an email.
  try {
    const general = findGeneralContactEmailViaGemini_(apiKey, senderName, returnAddress);
    if (general && general.email && general.sourceUrl) {
      const result = { status: 'found', email: general.email, sourceUrl: general.sourceUrl, pageUrl: (candidate && candidate.pageUrl) || '', upgraded: !!(general && general.upgraded), message: '', cached: false };
      if (key) setLookupCache_(key, result);
      return result;
    }
  } catch (err) {
    // A failed second pass keeps whatever the first pass found: the
    // card shows the opt-out page if there is one, else the registries
    // note — not an error.
    Logger.log('General contact lookup failed: ' + err);
  }

  if (candidate && candidate.pageUrl) {
    const result = { status: 'page_only', email: '', sourceUrl: '', pageUrl: candidate.pageUrl, upgraded: !!(candidate && candidate.upgraded), message: '', cached: false };
    if (key) setLookupCache_(key, result);
    return result;
  }

  // Nothing found at all — cached for a day, so reopening the same
  // digest card does not burn two more searches on the same answer.
  const notFound = { status: 'not_found', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false };
  if (key) setLookupCache_(key, notFound);
  return notFound;
}

// Two URLs for the same page often differ only by a trailing slash,
// the scheme, or www (the lookup once returned
// https://www.optoutprescreen.com without the trailing slash).
// Compare the address without those.
function urlsMatch_(a, b) {
  const norm = function (url) {
    return String(url || '').toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/+$/, '');
  };
  const x = norm(a);
  return x !== '' && x === norm(b);
}

function isGroundingRedirectUrl_(url) {
  return /^https:\/\/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\//i.test(String(url || '').trim());
}

function extractHostname_(url) {
  const m = String(url || '').match(/^https?:\/\/([^\/:?#]+)/i);
  return m ? m[1].toLowerCase().replace(/^www\./, '') : '';
}

function extractGroundingDomain_(source) {
  if (!source) return '';
  const candidates = [source.domain, source.title];
  for (let i = 0; i < candidates.length; i++) {
    const raw = String(candidates[i] || '').trim().toLowerCase().replace(/^www\./, '');
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(raw)) return raw;
  }
  return '';
}

function hostMatchesDomain_(host, domain) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  const d = String(domain || '').toLowerCase().replace(/^www\./, '');
  if (!h || !d) return false;
  return h === d || h.slice(-(d.length + 1)) === '.' + d;
}

function extractGroundingSources_(candidate) {
  const sources = [];
  const chunks = (candidate && candidate.groundingMetadata && candidate.groundingMetadata.groundingChunks) || [];
  chunks.forEach(function (ch) {
    if (ch && ch.web && ch.web.uri) {
      sources.push({
        uri: String(ch.web.uri).trim(),
        title: String(ch.web.title || '').trim(),
        domain: String(ch.web.domain || '').trim()
      });
    }
  });
  return sources;
}

// A lookup-found URL is only shown as a link when it is a well-formed
// https address the search actually returned. A malformed address, or
// one Google Search did not cite, is dropped — not shown as plain text
// either. When the API returns no grounding data at all, the model's
// answer is trusted as before. Real Gemini Search grounding chunks
// often return Google redirect URIs (vertexaisearch.cloud.google.com/
// grounding-api-redirect/...) with the source site's domain in `title`
// or `domain`; for those redirect chunks, matching the candidate URL's
// hostname against that domain keeps real citations while still
// rejecting unrelated hosts. Direct (non-redirect) chunks require an
// exact page URL match. An http:// address is rewritten to https://
// (the platform rewrites it anyway); when upgradeState is passed, the
// upgrade is recorded on it instead of just logged, so the lookup
// result can carry it to the card. Trailing sentence punctuation
// (".", ",", ";", ")") a model may have glued onto the end of a URL
// copied out of running text is stripped first.
function usableLookupUrl_(url, groundedUrls, upgradeState) {
  let u = String(url || '').trim();
  if (/^http:\/\//i.test(u)) {
    u = 'https://' + u.slice(7);
    if (upgradeState) {
      upgradeState.upgraded = true;
    } else {
      Logger.log('Lookup URL upgraded from http:// to https://: ' + u);
    }
  }
  u = u.replace(/[.,;)]+$/, '');
  if (!/^https:\/\/[^\s\/]+(\/\S*)?$/.test(u)) return '';
  const grounded = groundedUrls || [];
  if (grounded.length === 0) return u;
  const host = extractHostname_(u);
  const matched = grounded.some(function (entry) {
    const uri = typeof entry === 'string' ? entry : (entry && entry.uri) || '';
    if (urlsMatch_(uri, u)) return true;
    if (typeof entry === 'object' && entry && isGroundingRedirectUrl_(uri)) {
      const domain = extractGroundingDomain_(entry);
      if (domain && hostMatchesDomain_(host, domain)) return true;
    }
    return false;
  });
  return matched ? u : '';
}

/**
 * The user's own Gmail address, for keeping their own email out of
 * lookup results. Session is the only source — the address is never
 * stored — and anything that makes it unavailable just means no
 * own-email filtering for that run.
 *
 * @return {string} Lowercase effective-user email, or ''.
 */
function getUserEmail_() {
  try {
    if (typeof Session !== 'undefined' && Session.getEffectiveUser) {
      return String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
    }
  } catch (err) { /* no effective user available */ }
  return '';
}

// Placeholder domains a model may put in a made-up address: the IANA
// example domains, plus the generic stand-ins.
const PLACEHOLDER_EMAIL_DOMAINS = ['example.com', 'example.net', 'example.org', 'example.edu', 'domain.com', 'email.com'];

function isPlaceholderEmailDomain_(domain) {
  const d = String(domain || '').toLowerCase();
  for (var i = 0; i < PLACEHOLDER_EMAIL_DOMAINS.length; i++) {
    const base = PLACEHOLDER_EMAIL_DOMAINS[i];
    if (d === base || d.slice(-(base.length + 1)) === '.' + base) return true;
  }
  return false;
}

function cleanLookupEmail_(value) {
  let s = String(value || '').trim();
  if (!s) return '';
  s = s.replace(/^mailto:/i, '').trim().replace(/[.,;)>]+$/, '');
  if (/^(null|none|n\/a|unknown)$/i.test(s)) return '';
  if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(s)) return '';
  const domain = (s.split('@')[1] || '').toLowerCase();
  if (isPlaceholderEmailDomain_(domain)) return '';
  const ownEmail = getUserEmail_();
  if (ownEmail && s.toLowerCase() === ownEmail) return '';
  return s;
}

function cleanJsonUrl_(value) {
  const s = String(value || '').trim();
  if (!s || /^(null|none|n\/a|unknown)$/i.test(s)) return '';
  return s;
}

/**
 * Fallback email extraction from free-form model text, used when the
 * JSON reply carries no email. Takes the first address that is not a
 * placeholder and not the user's own email — a model that cannot find
 * a published address sometimes offers info@example.com, or the
 * recipient's own address read off the envelope.
 *
 * @param {string} text
 * @return {string} An email address, or ''.
 */
function extractFallbackEmail_(text) {
  const matches = String(text || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  for (var i = 0; i < matches.length; i++) {
    const cleaned = cleanLookupEmail_(matches[i]);
    if (cleaned) return cleaned;
  }
  return '';
}

function parseGeminiLookupResponse_(data) {
  const candidate = (data && data.candidates && data.candidates[0]) || {};
  const text = ((candidate.content && candidate.content.parts) || [])
    .filter(function (p) { return p && !p.thought; })
    .map(function (p) { return p.text || ''; }).join('\n');

  const groundedSources = extractGroundingSources_(candidate);
  const parsed = parseLookupJson_(text);
  let email = cleanLookupEmail_(parsed && parsed.email);
  let rawSourceUrl = cleanJsonUrl_(parsed && parsed.sourceUrl);
  const rawPageUrl = cleanJsonUrl_(parsed && parsed.optOutPageUrl);

  if (!email) {
    email = extractFallbackEmail_(text);
  }
  if (email && !rawSourceUrl && groundedSources.length > 0) {
    rawSourceUrl = groundedSources[0].uri;
  }

  const upgradeState = { upgraded: false };
  let sourceUrl = usableLookupUrl_(rawSourceUrl, groundedSources, upgradeState);
  // If Gemini returned only grounding redirect URIs with non-domain
  // titles (so hostname matching couldn't run), fall back to the
  // redirect URI that Google Search actually cited rather than
  // dropping a valid grounded result.
  if (email && !sourceUrl && groundedSources.length > 0) {
    const redirectSources = groundedSources.filter(function (s) { return isGroundingRedirectUrl_(s.uri); });
    const hasDirect = groundedSources.some(function (s) { return !isGroundingRedirectUrl_(s.uri); });
    const hasDomainHint = redirectSources.some(function (s) { return !!extractGroundingDomain_(s); });
    if (redirectSources.length > 0 && !hasDirect && !hasDomainHint) {
      sourceUrl = usableLookupUrl_(redirectSources[0].uri, groundedSources, upgradeState);
    }
  }
  const pageUrl = usableLookupUrl_(rawPageUrl, groundedSources, upgradeState);
  return { email: email, sourceUrl: sourceUrl, pageUrl: pageUrl, upgraded: upgradeState.upgraded };
}

/**
 * Turns a non-200 Gemini response into an error. A 404 means the
 * lookup model itself is gone — Gemini retires models, so the message
 * says so plainly and names the model to update in Code.gs, instead of
 * looking like a bad key or a permissions problem. The message reaches
 * the card through the lookup's existing 'error' status path.
 *
 * @param {number} code
 * @return {Error}
 */
function geminiHttpError_(code) {
  if (code === 404) {
    return new Error('Gemini API returned HTTP 404 — the lookup model (' + LOOKUP_MODEL + ') may have been retired. Update LOOKUP_MODEL in Code.gs to a current Gemini model.');
  }
  return new Error('Gemini API returned HTTP ' + code);
}

/**
 * Calls the Gemini API (generateContent, Google Search grounding) for a
 * company's published contact email. Returns {email, sourceUrl, pageUrl}
 * with empty strings when the model reports nothing published. Prefer an
 * opt-out, privacy, or customer-service address; when the company
 * publishes none, the best published general contact email is returned
 * instead, so the card can offer a draft — automation over exactness,
 * and the card still labels it "Found by search, not checked".
 *
 * Several companies can share a name — the first version of this prompt
 * asked for "Acme" and got info@acme-trading.example, a different
 * company (Acme Trading, Netherlands) instead of Acme Health Group
 * (acmehealth.example). So the prompt makes the return address the
 * disambiguator, the way Google's Web Guide and AI Overview do: it
 * searches the name together with the mailing address, identifies the
 * company's official website first, and never returns an email from a
 * different company that happens to share the name.
 *
 * @param {string} apiKey
 * @param {string} senderName
 * @param {string} returnAddress
 * @return {{email: string, sourceUrl: string, pageUrl: string}}
 */
function findCompanyEmailViaGemini_(apiKey, senderName, returnAddress) {
  const prompt =
    'Find a published email address for the company "' + senderName + '"' +
    (returnAddress ? ' (mailing address on the envelope: ' + returnAddress + ')' : '') +
    ' to contact about stopping its physical mail. ' +
    'Several companies can share a name. ' +
    (returnAddress ? 'Use the mailing address to tell them apart: search for the company name together with the mailing address, and pick the company whose mail uses that return address, or whose published address matches it. ' : '') +
    'First identify the company — its full name and its official website — and only then its email. ' +
    'Never return an email from a different company that happens to share the name. ' +
    'Prefer an opt-out, privacy, or customer-service email. If the company publishes no opt-out email, ' +
    'return its best published general contact email instead — check the company\'s contact page and any ' +
    'broker/employer or provider contact page or contact sheet — contact sheets are often PDF files; ' +
    'an address published there is acceptable even if it is meant for brokers, employers, or providers rather than members. ' +
    'Reply with JSON only: {"email": "the email address or null", ' +
    '"sourceUrl": "the URL of the page the email is published on, or null", ' +
    '"website": "the company\'s official website, or null", ' +
    '"optOutPageUrl": "the URL of the official page for opting out of physical mail or postal mailings if no email is published, or null"}. ' +
    'If no email is published anywhere, set email to null and say so — never invent an address. ' +
    'The opt-out page is for physical mail only, not unsubscribing from emails. ' +
    'If the only opt-out page you find is for managing email preferences or unsubscribing from emails, ' +
    'set optOutPageUrl to null — that is not a physical-mail opt-out page.';

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    tools: [{ google_search: {} }]
  };

  const response = UrlFetchApp.fetch(LOOKUP_GEMINI_URL + '?key=' + encodeURIComponent(apiKey), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  if (code !== 200) {
    throw geminiHttpError_(code);
  }

  const data = JSON.parse(response.getContentText() || '{}');
  return parseGeminiLookupResponse_(data);
}

/**
 * Second pass of the email lookup: finds the company's general contact
 * email when the opt-out-framed first pass found nothing at all. The
 * first pass asks about stopping physical mail, so its search looks at
 * opt-out pages — and can miss a plain published address like
 * contact@example.org on a library's terms page. This pass asks only for
 * the general contact email, so its search looks at the contact, terms,
 * and about pages instead — and, when the company's own site publishes
 * no email at all, at a reputable third-party page that publishes one,
 * such as the Better Business Bureau profile (a bank's complaints
 * contact lives on BBB, not on the bank's own site).
 * Same "Found by search, not checked" label and source-URL gate as
 * the first pass. Same disambiguation as the first pass too: several
 * companies can share a name, so the return address — passed in here,
 * not just in the first pass — is what tells them apart, and the model
 * identifies the company's official website before its email.
 *
 * @param {string} apiKey
 * @param {string} senderName
 * @param {string} returnAddress
 * @return {{email: string, sourceUrl: string, pageUrl: string}}
 */
function findGeneralContactEmailViaGemini_(apiKey, senderName, returnAddress) {
  const prompt =
    'Find the general contact email published on the website of the company "' + senderName + '"' +
    (returnAddress ? ' (mailing address on the envelope: ' + returnAddress + ')' : '') + '. ' +
    'Several companies can share a name. ' +
    (returnAddress ? 'Use the mailing address to tell them apart: search for the company name together with the mailing address, and pick the company whose mail uses that return address, or whose published address matches it. ' : '') +
    'First identify the company — its full name and its official website — and only then its email. ' +
    'Never return an email from a different company that happens to share the name. ' +
    'Look at the company\'s contact page, terms page, and about page, and any broker/employer contact sheet (often a PDF file) — the address is often a general one like questions@, info@, or contact@. ' +
    'If the company publishes no email address on its own website, a general contact email published on a reputable third-party page — for example the Better Business Bureau (BBB) profile for the company — is acceptable instead; say which page it is published on. ' +
    'Reply with JSON only: {"email": "the published email address, or null", ' +
    '"sourceUrl": "the URL of the page the email is published on, or null", ' +
    '"website": "the company\'s official website, or null"}. ' +
    'If no email address is published anywhere, set email, sourceUrl, and website to null — never invent an address.';

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    tools: [{ google_search: {} }]
  };

  const response = UrlFetchApp.fetch(LOOKUP_GEMINI_URL + '?key=' + encodeURIComponent(apiKey), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  if (code !== 200) {
    throw geminiHttpError_(code);
  }

  const data = JSON.parse(response.getContentText() || '{}');
  const parsed = parseGeminiLookupResponse_(data);
  return { email: parsed.email, sourceUrl: parsed.sourceUrl, pageUrl: '', upgraded: parsed.upgraded };
}

/**
 * Identifies the company that sent a piece of physical mail from the
 * OCR text read off its envelope scan. This replaces the old hardcoded
 * sender directory: no company names, aliases, emails, or opt-out
 * pages are stored in the code any more — Gemini reads the sender name
 * out of the scan text at runtime. Plain extraction, no Search
 * grounding: the name is in the text supplied, not on the web.
 *
 * @param {string} apiKey
 * @param {string} ocrText
 * @return {{companyName: string}}
 */
function identifySenderViaGemini_(apiKey, ocrText) {
  const prompt =
    'Identify the company that sent this piece of physical mail from the OCR text below. ' +
    'Reply with JSON only: {"companyName": "the company name as printed on the envelope, or null"}. ' +
    'If the text names no company, set companyName to null — never guess. ' +
    'Use the organization name in the return-address block, not an advertisement headline, ' +
    'postage label, processing code, recipient name, or recipient address. ' +
    'For a short name that has an expanded form elsewhere on the envelope, return the expanded form. ' +
    'Do not use the recipient\'s name or address as the company name.\n\n' +
    'OCR text:\n' + String(ocrText || '');

  const payload = {
    contents: [{ parts: [{ text: prompt }] }]
  };

  const response = UrlFetchApp.fetch(LOOKUP_GEMINI_URL + '?key=' + encodeURIComponent(apiKey), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const code = response.getResponseCode();
  if (code !== 200) {
    throw geminiHttpError_(code);
  }

  const data = JSON.parse(response.getContentText() || '{}');
  const candidate = (data.candidates && data.candidates[0]) || {};
  const text = ((candidate.content && candidate.content.parts) || [])
    .map(function (p) { return p.text || ''; }).join('\n');

  const parsed = parseIdentifyJson_(text);
  return { companyName: (parsed && parsed.companyName) || '' };
}

/**
 * Extracts the JSON object from the identification reply text, if any.
 *
 * @param {string} text
 * @return {{companyName: string}|null}
 */
function parseIdentifyJson_(text) {
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1));
    return {
      companyName: (obj.companyName && String(obj.companyName)) || ''
    };
  } catch (err) {
    return null;
  }
}

/**
 * Tries to remove the user's own saved name and address from OCR text
 * before it is sent to Gemini to identify a sender. Envelope scans
 * print the recipient's name and delivery address, and that text
 * would otherwise go to Gemini with the rest of the scan. Matching
 * tolerates OCR variation: case, punctuation, a middle name present,
 * absent, or as an initial, the name in "Last, First" order, a first
 * initial plus the last name, a spelled-out street suffix ("Road") vs
 * its abbreviation ("Rd"), a unit designator written any way
 * ("APT 4", "# 4", "Apt. 4", or a bare number), a unit number
 * misread by one character (a lookalike digit, or one digit dropped
 * or added), street words run together ("123 MainSt"), a PO Box
 * address in any of its written forms, and line breaks or commas
 * anywhere between the parts. A short truncated remnant after the
 * street ("# Lo" for a cut-off apartment-complex name) goes with the
 * address. It is a best effort, not a guarantee: an unusual misread
 * can still slip through, which is why the card and privacy policy
 * say the app tries to remove the details. Only the user's own
 * details are removed: a sender's return address, a different name,
 * or a different ZIP in the same text is left alone — the street
 * match needs the user's own street number, and the city / state /
 * ZIP are only removed as part of the full address, never on their
 * own.
 *
 * @param {string} ocrText
 * @return {string} The text with the user's name and address removed
 *     where they could be recognised.
 */
function redactOwnDetailsFromOcrText_(ocrText) {
  const text = String(ocrText || '');
  if (!text) return '';
  const profile = getUserProfile_();
  const name = (profile.name || '').trim();
  const address = (profile.address || '').trim();
  if (!name && !address) return text;

  // Words with their character offsets, so matched spans can be cut
  // out of the original text.
  const tokens = [];
  const wordRe = /[A-Za-z0-9]+/g;
  let m;
  while ((m = wordRe.exec(text)) !== null) {
    tokens.push({ word: m[0], start: m.index, end: m.index + m[0].length });
  }
  if (!tokens.length) return text;
  const lower = tokens.map(function (t) { return t.word.toLowerCase(); });
  const cut = []; // [start, end) char ranges to remove

  function cutTokens(from, to) {
    if (to > from) cut.push([tokens[from].start, tokens[to - 1].end]);
  }

  // Canonical street-suffix form ("road" and "rd" are both "rd").
  function canonicalSuffix(word) {
    const upper = String(word || '').toUpperCase();
    return USPS_STREET_SUFFIXES_[upper] || upper;
  }

  // --- the saved name: full, first+last, or first+initial+last ---
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean).map(function (w) { return w.toLowerCase(); });
    const candidates = [];
    if (parts.length >= 2) {
      const first = parts[0];
      const last = parts[parts.length - 1];
      candidates.push(parts); // full name, middle included
      if (parts.length >= 3) {
        candidates.push([first, parts[1].charAt(0), last]); // middle initial
        candidates.push([last, first, parts[1]]); // "Last, First Middle"
        candidates.push([last, first, parts[1].charAt(0)]); // "Last, First M."
      }
      candidates.push([first, last]); // no middle
      candidates.push([last, first]); // "Last, First"
      // Longest candidates first, so when two overlap at the same
      // start ("Morgan, Alex" inside "Morgan, Alex Taylor") the
      // longest span is the one kept.
    }
    for (let i = 0; i < tokens.length; i++) {
      for (let c = 0; c < candidates.length; c++) {
        const cand = candidates[c];
        if (i + cand.length > tokens.length) continue;
        let ok = true;
        for (let j = 0; j < cand.length; j++) {
          if (lower[i + j] !== cand[j]) { ok = false; break; }
        }
        if (ok) {
          let end = tokens[i + cand.length - 1].end;
          // A trailing initial ("Morgan, Alex T."): swallow the
          // period after it, or it is left behind as a stray ".".
          if (cand[cand.length - 1].length === 1 && text[end] === '.') end++;
          cut.push([tokens[i].start, end]);
        }
      }
    }
    // First initial plus last name ("A. Morgan", "A Morgan"): the
    // initial must be a single capital letter as printed, so a
    // lowercase article ("bought a Morgan mug") is left alone.
    if (parts.length >= 2) {
      const last = parts[parts.length - 1];
      for (let i = 0; i + 1 < tokens.length; i++) {
        if (/^[A-Z]$/.test(tokens[i].word) &&
            tokens[i].word.toLowerCase() === parts[0].charAt(0) &&
            lower[i + 1] === last) {
          cutTokens(i, i + 2);
        }
      }
    }
  }

  // --- the saved address: the full address, or the street part alone ---
  if (address) {
    const parsed = splitMailingAddress_(address);
    const cityWords = String(parsed.city || '').split(/\s+/).filter(Boolean);
    const state = String(parsed.state || '').toLowerCase();
    const zip5 = String(parsed.zip || '').slice(0, 5);
    const isShortFiller = function (w) {
      return /^[a-z]+$/.test(w) && w.length <= 4;
    };
    // Full address from the token after the street or box part: the
    // city, state, and ZIP, with at most two short filler tokens
    // before the city for a truncated remnant after the street
    // ("# Lo" for a cut-off apartment-complex name). The city is
    // tried first at each step, so a short city word ("New" in
    // "New York") is read as the city, not filler. Returns the end
    // token index, or -1 when the full address is not there.
    function tryFullAddress_(j) {
      for (let f = 0; f <= 2; f++) {
        let jj = j;
        let ok = true;
        for (let t = 0; t < f; t++) {
          if (jj >= tokens.length || !isShortFiller(lower[jj])) { ok = false; break; }
          jj++;
        }
        if (!ok) break;
        let c = 0;
        while (c < cityWords.length && jj < tokens.length && lower[jj] === cityWords[c].toLowerCase()) { jj++; c++; }
        if (c < cityWords.length) continue;
        if (!state || jj >= tokens.length || lower[jj] !== state) continue;
        jj++;
        if (jj >= tokens.length || lower[jj] !== zip5) continue;
        jj++;
        if (jj < tokens.length && /^\d{4}$/.test(lower[jj])) jj++; // +4
        return jj;
      }
      return -1;
    }

    // A PO Box saved address ("PO Box 123"): the box number as
    // printed in any of its written forms ("P.O. Box 123", "POB
    // 123", "Box 123"). A street address never reaches this branch.
    const poBox = String(address).match(/^(?:P\.?\s*O\.?\s+BOX|POB|BOX)\s+(\d+)/i);
    if (poBox) {
      const boxNumber = poBox[1];
      for (let i = 0; i < tokens.length; i++) {
        let j = -1;
        if (lower[i] === 'po' && lower[i + 1] === 'box' && lower[i + 2] === boxNumber) j = i + 3;
        else if (lower[i] === 'p' && lower[i + 1] === 'o' && lower[i + 2] === 'box' && lower[i + 3] === boxNumber) j = i + 4;
        else if (lower[i] === 'pob' && lower[i + 1] === boxNumber) j = i + 2;
        else if (lower[i] === 'box' && lower[i + 1] === boxNumber) j = i + 2;
        if (j === -1) continue;
        const fullEnd = tryFullAddress_(j);
        if (fullEnd !== -1) {
          cutTokens(i, fullEnd);
          continue;
        }
        cutTokens(i, j);
      }
    }

    const streetWords = String(parsed.street || '').split(/\s+/).filter(Boolean);
    if (!poBox && streetWords.length >= 2 && /^\d+$/.test(streetWords[0])) {
      const number = streetWords[0];
      // Street name words: all but the number and the last word (the
      // suffix), each matched as printed — only the suffix varies.
      const nameWords = streetWords.slice(1, -1).map(function (w) { return w.toLowerCase(); });
      const suffix = canonicalSuffix(streetWords[streetWords.length - 1]);
      // Unit: designator + number, a bare number, a bare designator
      // with no number ("REAR"), or nothing at all.
      let unitNumber = '';
      const apt = String(parsed.apartment || '').trim();
      if (apt) {
        const aptParts = apt.split(/\s+/).filter(Boolean);
        unitNumber = aptParts[aptParts.length - 1].toLowerCase();
      }
      const isUnitDesignator = function (w) {
        return !!USPS_SECONDARY_UNIT_DESIGNATORS_[String(w || '').toUpperCase()];
      };
      // One OCR confusion on the unit token: a digit read as its
      // lookalike (4 as 9, 0 as O, 1 as I, 5 as S, 8 as B), or one
      // digit dropped or added. The tolerance only ever applies to
      // the unit token itself, right after the user's own street
      // has matched — never to numbers elsewhere in the text. A
      // unit one confusion away is treated as a misread of the
      // saved unit, so a genuinely different unit that close (for
      // example APT 9 when the saved unit is APT 4) is removed
      // too; a further-apart unit is still left alone.
      const OCR_CONFUSIONS_ = {
        '0': ['O'], 'O': ['0'],
        '1': ['I'], 'I': ['1'],
        '5': ['S'], 'S': ['5'],
        '8': ['B'], 'B': ['8'],
        '4': ['9'], '9': ['4']
      };
      function isNearUnitNumber_(token, unit) {
        const a = String(token || '').toUpperCase();
        const b = String(unit || '').toUpperCase();
        if (a === b) return true;
        if (!/^[A-Z0-9]+$/.test(a) || !/^[A-Z0-9]+$/.test(b)) return false;
        if (a.length === b.length) {
          let diffs = 0;
          for (let k = 0; k < a.length; k++) {
            if (a[k] === b[k]) continue;
            if ((OCR_CONFUSIONS_[b[k]] || []).indexOf(a[k]) === -1) return false;
            diffs++;
          }
          return diffs === 1;
        }
        // One digit dropped or added.
        if (Math.abs(a.length - b.length) === 1) {
          const longer = a.length > b.length ? a : b;
          const shorter = a.length > b.length ? b : a;
          for (let k = 0; k < longer.length; k++) {
            if (/\d/.test(longer[k]) && longer.slice(0, k) + longer.slice(k + 1) === shorter) return true;
          }
        }
        return false;
      }
      // Spellings of the saved suffix, for a street printed as one
      // token ("MainStreet" as well as "MainSt").
      const suffixSpellings = nameWords.length ?
        Object.keys(USPS_STREET_SUFFIXES_).filter(function (k) { return USPS_STREET_SUFFIXES_[k] === suffix; }).map(function (k) { return k.toLowerCase(); }) : [];
      const nameJoined = nameWords.join('');
      // Exact street: number, name words, suffix as separate tokens.
      function matchExactStreet_(i) {
        if (lower[i] !== number) return -1;
        let j = i + 1;
        let k = 0;
        while (k < nameWords.length && j < tokens.length && lower[j] === nameWords[k]) { j++; k++; }
        if (k < nameWords.length) return -1;
        if (j >= tokens.length || canonicalSuffix(lower[j]) !== suffix) return -1;
        return j + 1;
      }
      // Joined street: the number, name, and suffix run together
      // ("123 MainSt", "123MainSt", "123Main St"), in one to three
      // tokens. Returns the end token index, or -1.
      function matchJoinedStreet_(i) {
        if (!nameWords.length) return -1;
        let concat = '';
        for (let n = 0; n < 3 && i + n < tokens.length; n++) {
          concat += lower[i + n];
          if (concat.slice(0, number.length) !== number) return -1;
          const rest = concat.slice(number.length);
          for (let s = 0; s < suffixSpellings.length; s++) {
            if (rest === nameJoined + suffixSpellings[s]) return i + n + 1;
          }
          if (rest === nameJoined && i + n + 1 < tokens.length &&
              canonicalSuffix(lower[i + n + 1]) === suffix) {
            return i + n + 2;
          }
        }
        return -1;
      }
      // The unit after the street, in any form — or no unit at all.
      // Returns the end token index, or -1 when a designator
      // carries a clearly different number: that is a different
      // unit, not the user's, so the whole match is skipped rather
      // than cutting the street alone.
      function consumeUnit_(j) {
        if (!unitNumber) return j;
        if (j < tokens.length && isNearUnitNumber_(lower[j], unitNumber)) return j + 1;
        if (j < tokens.length && isUnitDesignator(lower[j])) {
          if (j + 1 < tokens.length && isNearUnitNumber_(lower[j + 1], unitNumber)) return j + 2;
          return -1;
        }
        return j;
      }
      for (let i = 0; i < tokens.length; i++) {
        let j = matchExactStreet_(i);
        if (j === -1) j = matchJoinedStreet_(i);
        if (j === -1) continue;
        const afterUnit = consumeUnit_(j);
        if (afterUnit === -1) continue;
        const fullEnd = tryFullAddress_(afterUnit);
        if (fullEnd !== -1) {
          cutTokens(i, fullEnd);
          continue;
        }
        // No full address: the street part alone is still the user's
        // delivery address, so it goes — unit included.
        cutTokens(i, afterUnit);
      }
    }
  }

  if (!cut.length) return text;
  cut.sort(function (a, b) { return a[0] - b[0]; });
  let out = '';
  let at = 0;
  for (let c = 0; c < cut.length; c++) {
    if (cut[c][0] < at) continue; // overlapping span, already removed
    out += text.slice(at, cut[c][0]);
    at = cut[c][1];
  }
  out += text.slice(at);
  return normalizeWhitespace_(out);
}

// The sender-name extension reads one OCR line at a time, so the
// redaction it runs on must keep the line breaks: the whole-text
// redaction above collapses them (its final normalizeWhitespace_
// joins every line into one), and on one long line the extension
// would pick up words from the next block instead — "Navy Federal"
// would grow to "Navy Federal Po Box" instead of "Navy Federal
// Credit Union". Redacting line by line removes the user's name and
// any address parts on the name's own line — the only words the
// extension can ever pick up — and leaves the other lines, and the
// sender's own print on them, untouched.
function redactOwnDetailsPerLine_(ocrText) {
  return String(ocrText || '').split(/\r?\n/).map(function (line) {
    return redactOwnDetailsFromOcrText_(line);
  }).join('\n');
}

/**
 * Names the sender of one envelope scan via Gemini, or '' when the key,
 * name, or address is not saved or the call fails. A failed
 * identification must not break the OCR tap — the card asks the user
 * for the company name instead. The app tries to remove the saved name and address
 * from the OCR text before it is sent (see
 * redactOwnDetailsFromOcrText_); the redacted text is used locally
 * below too, to grow a shortened name back from the envelope print —
 * the sender's own print is never the user's details, so the growth
 * still works, and the user's name can never join the name. The
 * extension reads one line at a time, so it gets the per-line
 * redaction (redactOwnDetailsPerLine_), which keeps the line breaks
 * the whole-text redaction collapses.
 *
 * @param {string} ocrText
 * @return {string} The company name, or ''.
 */
function identifyOcrSender_(ocrText) {
  if (!geminiCallReady_()) return '';
  const apiKey = getLookupApiKey_();
  try {
    const result = identifySenderViaGemini_(apiKey, redactOwnDetailsFromOcrText_(ocrText));
    const name = (result && result.companyName) || '';
    // Gemini shortens some names ("NAVY FEDERAL" for Navy Federal
    // Credit Union) — the full name is printed elsewhere on the
    // envelope, so grow it back before the guards below.
    const extended = extendSenderNameFromOcrText_(name, redactOwnDetailsPerLine_(ocrText));
    // A one-token name of three letters or fewer is a fragment, not
    // a name — see isShortTokenName_. A name containing the user's
    // own name is the recipient read as the sender.
    var isEnvelopePrint = false;
    for (var i = 0; i < NON_NAME_LINES_.length; i++) {
      if (NON_NAME_LINES_[i].test(extended)) { isEnvelopePrint = true; break; }
    }
    return (isShortTokenName_(extended) || isOverlongName_(extended) ||
      nameHasSentenceWord_(extended) || nameHasOwnName_(extended) ||
      isEnvelopePrint || /\d/.test(extended)) ? '' : extended;
  } catch (err) {
    Logger.log('Sender identification failed: ' + err);
    return '';
  }
}

// A name that is a single token of three letters or fewer — "CPL" —
// is a fragment, not a name: it is what Drive OCR makes of a name
// line cut off at the top of the envelope window (the Jul 18, 2026
// digest's "MAIL PROCESSING CENTER" line read as "CPL"). A real
// sender name is longer or multi-word. Four-letter names ("AARP")
// are kept: the line between a fragment and a short real name is
// drawn at three.
function isShortTokenName_(name) {
  var clean = normalizeWhitespace_(name || '');
  return clean.length > 0 && clean.length <= 3 && clean.indexOf(' ') === -1;
}

// A headline is not a name: a line with more than eight words or
// more than sixty characters is a sentence from the envelope's
// printed ad, not the sender's name. Real sender names are short —
// three to seven words ("Pennsylvania Democratic Party" is three,
// "The Humane Society of the United States" is seven). The same
// limit applies to a joined two-line name.
function isOverlongName_(name) {
  var clean = normalizeWhitespace_(name || '');
  if (!clean) return false;
  return clean.length > 60 || clean.split(/\s+/).length > 8;
}

// Postage print, not part of a sender name: the words around a
// permit indicia ("FIRST CLASS MAIL U.S. POSTAGE PAID", "PERMIT
// NO. G-10"). A name never grows past one of these.
function isPostageWord_(word) {
  var clean = String(word || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  return ['PAID', 'POSTAGE', 'MAIL', 'FIRST', 'CLASS', 'PRESORTED', 'PRSRT', 'STD', 'PERMIT', 'NO', 'US', 'ECRWSS', 'NONPROFIT', 'ORG', 'BULK', 'RATE'].indexOf(clean) !== -1;
}

// Words that start a sentence, not a company name: the line "Your
// local CVS Pharmacy is here for you" follows the name with "is" —
// a headline sentence, not a longer name. When the first word after
// the name on a line is one of these, that line grows nothing; the
// search moves on to the next line, where the full name may be
// printed ("NAVY FEDERAL CREDIT UNION" in the postage indicia).
// "OF" is deliberately not in the list — "Bureau of Driver
// Licensing" and "Association of Ambler" grow through it — and
// neither is "NEW" ("New Balance").
function isSentenceWord_(word) {
  var clean = String(word || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  return ['IS', 'ARE', 'WAS', 'WERE', 'BE', 'BEEN', 'HAS', 'HAVE', 'HERE', 'THERE', 'YOU', 'YOUR', 'YOURS', 'WE', 'US', 'OUR', 'OURS', 'THEY', 'THEM', 'THEIR', 'HE', 'SHE', 'IT', 'ITS', 'THIS', 'THAT', 'THESE', 'THOSE', 'WITH', 'WITHOUT', 'FROM', 'FOR', 'AND', 'OR', 'BUT', 'NOT', 'TO', 'IN', 'ON', 'AT', 'BY'].indexOf(clean) !== -1;
}

// A name Gemini or the envelope print shortened: the full name is
// often printed elsewhere on the envelope — the Navy Federal scan's
// logo reads "NAVY FEDERAL", but the postage indicia reads "NAVY
// FEDERAL CREDIT UNION", and the OCR text has both. When the OCR
// text holds the returned name followed on the same line by more
// name-like words, those words join the name. Only plain alphabetic
// words count (no numbers, ZIPs, or postage print), at most three
// of them, and the result stays within the headline limit, so a
// name never grows into a sentence. A line whose first word after
// the name is a sentence word ("is here for you" after "CVS
// Pharmacy") grows nothing — it is a headline, not a longer name.
// A word already in the name never joins it again: the Amazon
// envelope prints "Amazon.com" twice on one line, and without this
// the name reads "Amazon.com Amazon.com". A name already at its full
// length, or with nothing after it on its line, comes back
// unchanged.
function extendSenderNameFromOcrText_(name, ocrText) {
  var clean = String(name || '').trim();
  if (!clean) return '';
  var lower = clean.toLowerCase();
  var lines = String(ocrText || '').split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    var at = line.toLowerCase().indexOf(lower);
    if (at === -1) continue;
    var after = line.slice(at + clean.length).trim();
    if (!after) continue;
    var words = after.split(/\s+/).filter(Boolean);
    var extra = [];
    // The name's own words, lowercased and punctuation-free, so a
    // word already in the name is never appended again.
    var nameWords = clean.toLowerCase().split(/\s+/).map(function (w) { return w.replace(/[^a-z0-9]/g, ''); });
    for (var j = 0; j < words.length && extra.length < 3; j++) {
      var w = words[j];
      if (!/^[A-Za-z][A-Za-z'.-]*$/.test(w)) break;
      // A sentence word first means this line is a headline, not a
      // longer name: it grows nothing, and the search moves on.
      if (j === 0 && isSentenceWord_(w)) break;
      if (isPostageWord_(w)) break;
      if (nameWords.indexOf(String(w).toLowerCase().replace(/[^a-z0-9]/g, '')) !== -1) break;
      extra.push(w);
    }
    if (!extra.length) continue;
    var extended = (clean + ' ' + extra.join(' ')).trim();
    if (isOverlongName_(extended)) continue;
    return toTitleCase_(extended);
  }
  return clean;
}

// The recipient's name on the envelope ("ALEX TAYLOR MORGAN") is
// not the sender — even when the saved profile name ("Alex Morgan")
// leaves out a middle name. The line is the user's name when every
// word of the saved name appears in it, in order.
function lineIsOwnName_(line, ownName) {
  var ownWords = normalizeWhitespace_(ownName || '').toLowerCase().split(/\s+/).filter(function (w) { return w; });
  if (!ownWords.length) return false;
  var words = normalizeWhitespace_(line || '').toLowerCase().split(/\s+/);
  var j = 0;
  for (var i = 0; i < words.length && j < ownWords.length; i++) {
    if (words[i] === ownWords[j]) j++;
  }
  return j === ownWords.length;
}

// A cached name a headline grew ("Cvs Pharmacy Is Here for You"):
 // any word of it is a sentence word, so it is re-identified on
 // reopen the way a short, overlong, or recipient name is.
function nameHasSentenceWord_(name) {
  var words = String(name || '').split(/\s+/).filter(Boolean);
  for (var i = 0; i < words.length; i++) {
    if (isSentenceWord_(words[i])) return true;
  }
  return false;
}

// A cached name that is the same words twice ("Amazon.com Amazon.com"
// — the Dec 26 scans print the name twice on one line, and the old
// extension appended the duplicate): the whole name repeated, first
// half equals second half, case-insensitive, punctuation-stripped. A
// legit name that merely repeats one word inside it ("Toys Toys R Us")
// does not trigger — only an exact repetition of the whole name.
function isDoubledName_(name) {
  var words = String(name || '').toLowerCase().split(/\s+/).filter(Boolean).map(function (w) { return w.replace(/[^a-z0-9]/g, ''); });
  if (words.length < 2 || words.length % 2 !== 0) return false;
  var half = words.length / 2;
  for (var i = 0; i < half; i++) {
    if (words[i] !== words[i + half]) return false;
  }
  return true;
}

// A name that contains the user's own name — the recipient's name
// read as the sender's.
function nameHasOwnName_(name) {
  var ownName = '';
  try { ownName = (getUserProfile_().name || '').trim(); } catch (e) { ownName = ''; }
  return !!ownName && lineIsOwnName_(name, ownName);
}

// The street the user lives on, as number + street-name words, from
// the saved profile address ("123 Main St APT 4, ..." ->
// number 123, name words [main]). A street anchor that
// matches it is the delivery address, not the sender's return
// address — the PennDOT envelope's return block has no street at
// all, so the only street match in its OCR text is the delivery
// address.
function isOwnStreet_(matchText) {
  var saved = '';
  try { saved = getUserProfile_().address || ''; } catch (e) { saved = ''; }
  var first = String(saved).split(',')[0] || '';
  var savedParts = normalizeWhitespace_(first).toLowerCase().split(/\s+/);
  var aptAt = savedParts.indexOf('apt');
  if (aptAt !== -1) savedParts = savedParts.slice(0, aptAt);
  var matchParts = normalizeWhitespace_(matchText || '').toLowerCase().split(/\s+/);
  if (savedParts.length < 2 || matchParts.length < 2) return false;
  if (savedParts[0] !== matchParts[0]) return false;
  var savedName = savedParts.slice(1, -1).join(' ');
  var matchName = matchParts.slice(1, -1).join(' ');
  return savedName.length > 0 && savedName === matchName;
}

// Envelope print that is never the sender's name, even when it sits
// above the return address: postage and handling lines.
const NON_NAME_LINES_ = [
  /presorted/i, /first-class/i, /first class/i, /u\.?s\.? postage paid/i,
  /postage paid/i, /addressee/i, /return service requested/i,
  /address service requested/i, /do not remit/i, /non-profit/i,
  /nonprofit/i, /prst std/i, /presort/i
];

/**
 * Fallback sender name when Gemini names no company: the organization
 * name printed above the return address on the envelope itself, up to
 * two lines ("COMMUNITY AMBULANCE" / "ASSOCIATION OF AMBLER"). The
 * return address block is the sender's address, so the lines above it
 * are the sender's name as printed — e.g. "MAIL PROCESSING CENTER"
 * above "PO Box 600, Rivertown, OH 43001". Department, attention,
 * mail-code, and street lines between the name and the address are
 * skipped, as are postage/handling print, code and date lines, and the
 * recipient's own name. A line longer than eight words or sixty
 * characters is a headline sentence, not a name line, and ends the
 * walk — and a joined name over that length is rejected too. Returns
 * '' when no such lines exist, so the card keeps asking the user for
 * the name instead of showing a guess.
 * Needs no API key: it reads the envelope text directly.
 *
 * @param {string} ocrText
 * @return {string} The sender name in title case, or ''.
 */
function senderNameFromReturnAddress_(ocrText) {
  var clean = String(ocrText || '');
  var anchor = clean.match(/(?:P\.?\s*O\.?\s*Box|P0\.?\s*Box|Post\s+Office\s+Box|P\.?\s*O\.?\s*B\.?|POB|Box)\s+\d+/i);
  var anchorIndex = -1;
  if (anchor) {
    anchorIndex = anchor.index;
  } else {
    var streetRe = /\b(?:\d{1,6}|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\s+[A-Za-z0-9.'\- ]{3,45}?\s+(?:St|Street|Rd|Road|Ave|Avenue|Ln|Lane|Dr|Drive|Blvd|Way|Ct|Court|Pike)\b\.?/gi;
    var streetMatch;
    while ((streetMatch = streetRe.exec(clean)) !== null) {
      // The delivery address is a street match too — never anchor on
      // the user's own street.
      if (!isOwnStreet_(streetMatch[0])) { anchorIndex = streetMatch.index; break; }
    }
  }
  if (anchorIndex === -1) return '';
  var ownName = '';
  try { ownName = (getUserProfile_().name || '').trim().toLowerCase(); } catch (e) { ownName = ''; }
  // Walk up from the anchor collecting the organization name, which
  // can span two lines ("COMMUNITY AMBULANCE" / "ASSOCIATION OF
  // AMBLER"). Department, attention, mail-code, and street lines
  // between the name and the anchor are skipped, not collected; the
  // walk stops at the first line that is neither skippable nor a name.
  var lines = clean.substring(0, anchorIndex).split('\n');
  var collected = [];
  for (var i = lines.length - 1; i >= 0 && collected.length < 2; i--) {
    var line = normalizeWhitespace_(lines[i] || '');
    if (!line) continue;
    if (/^(dept\.?|department|attn:?|attention|mail code)\b/i.test(line)) continue;
    if (/\b(?:\d{1,6}|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\s+[A-Za-z0-9.'\- ]{3,45}?\s+(?:St|Street|Rd|Road|Ave|Avenue|Ln|Lane|Dr|Drive|Blvd|Way|Ct|Court|Pike)\b\.?/i.test(line)) continue;
    if (/[0-9]/.test(line)) break;
    if (line.length < 3 || !/[A-Za-z]{2}/.test(line)) break;
    if (ownName && lineIsOwnName_(line, ownName)) break;
    var isPrint = false;
    for (var j = 0; j < NON_NAME_LINES_.length; j++) {
      if (NON_NAME_LINES_[j].test(line)) { isPrint = true; break; }
    }
    if (isPrint) break;
    // A headline sentence above the name is not a second name line:
    // it ends the name block instead of joining the name.
    if (isOverlongName_(line)) break;
    collected.unshift(line);
  }
  if (!collected.length) return '';
  var name = toTitleCase_(collected.join(' '));
  return (isShortTokenName_(name) || isOverlongName_(name) || nameHasOwnName_(name)) ? '' : name;
}

// "MAIL PROCESSING CENTER" -> "Mail Processing Center". OCR text is
// all caps, so every word is lowercased first except a short list of
// abbreviations that stay uppercase, and small words (of, the, and)
// that stay lowercase unless they start the name.
function toTitleCase_(line) {
  var keepUpper = { 'LLC': true, 'LP': true, 'LLP': true, 'INC': true, 'USA': true, 'US': true };
  var keepLower = { 'a': true, 'an': true, 'the': true, 'of': true, 'for': true, 'and': true, 'or': true, 'in': true, 'on': true, 'at': true, 'to': true, 'by': true, 'with': true };
  var words = String(line || '').split(/\s+/);
  return words.map(function (word, idx) {
    var upper = word.toUpperCase();
    if (keepUpper[upper]) return upper;
    var lower = word.toLowerCase();
    if (idx > 0 && keepLower[lower]) return lower;
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }).join(' ');
}

// Sender names remembered by return address: the same sender mails
// again, and its next envelope may have the name line cut off (the
// Jul 18, 2026 digest's "MAIL PROCESSING CENTER" read as "CPL"), so
// a name learned from one clean scan — or typed in by the user — is
// reused for the next scan from the same address. The key uses only
// the P.O. Box or street number plus the 5-digit ZIP, so a misread
// +4 (19456-0800 for 19456-0600) still matches. There is no expiry:
// a sender's name does not go stale, and a correction overwrites the
// entry.
const SENDER_BY_ADDRESS_PREFIX = 'DU_SENDER_BY_ADDR_';

function senderAddressKey_(returnAddress) {
  var clean = String(returnAddress || '');
  var zip = clean.match(/\b(\d{5})(?:-\d{4})?\b/);
  if (!zip) return '';
  var zip5 = zip[1];
  var box = clean.match(/P\.?\s*O\.?\s*Box\s+(\d+)/i);
  if (box) return 'pobox-' + box[1] + '-' + zip5;
  var spelled = { 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10 };
  var suffixes = { 'street': 'st', 'road': 'rd', 'avenue': 'ave', 'lane': 'ln', 'drive': 'dr', 'boulevard': 'blvd', 'court': 'ct', 'st': 'st', 'rd': 'rd', 'ave': 'ave', 'ln': 'ln', 'dr': 'dr', 'blvd': 'blvd', 'ct': 'ct', 'way': 'way', 'pike': 'pike' };
  var street = clean.match(/\b(\d{1,6}|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\s+([A-Za-z0-9.'\- ]+?)\s+(St|Street|Rd|Road|Ave|Avenue|Ln|Lane|Dr|Drive|Blvd|Way|Ct|Court|Pike)\b\.?/i);
  if (!street) return '';
  var num = spelled[String(street[1]).toLowerCase()] || street[1];
  var suffix = suffixes[String(street[3]).toLowerCase()] || String(street[3]).toLowerCase();
  var namePart = (num + ' ' + street[2] + ' ' + suffix).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return namePart + '-' + zip5;
}

function rememberSenderByAddress_(returnAddress, senderName) {
  var key = senderAddressKey_(returnAddress);
  var name = normalizeWhitespace_(senderName || '');
  if (!key || !name || isShortTokenName_(name)) return;
  try {
    PropertiesService.getUserProperties().setProperty(SENDER_BY_ADDRESS_PREFIX + key, name);
  } catch (err) { /* best-effort: a forgotten name just asks again */ }
}

function senderNameByAddress_(returnAddress) {
  var key = senderAddressKey_(returnAddress);
  if (!key) return '';
  try {
    return normalizeWhitespace_(PropertiesService.getUserProperties().getProperty(SENDER_BY_ADDRESS_PREFIX + key) || '');
  } catch (err) {
    return '';
  }
}

/**
 * Extracts the JSON object from the model's reply text, if any.
 *
 * @param {string} text
 * @return {{email: string, sourceUrl: string, optOutPageUrl: string}|null}
 */
function parseLookupJson_(text) {
  if (!text) return null;
  const cleaned = String(text).replace(/```(?:json)?/gi, '');
  const toResult = function (obj) {
    if (!obj || typeof obj !== 'object') return null;
    return {
      email: cleanLookupEmail_(obj.email),
      sourceUrl: cleanJsonUrl_(obj.sourceUrl),
      optOutPageUrl: cleanJsonUrl_(obj.optOutPageUrl)
    };
  };
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return toResult(JSON.parse(cleaned.slice(start, end + 1)));
  } catch (err) {
    // Handle stray braces in prose before/after the JSON object.
    const matches = cleaned.match(/\{[^{}]*\}/g) || [];
    for (let i = matches.length - 1; i >= 0; i--) {
      try {
        const obj = JSON.parse(matches[i]);
        if (obj && (Object.prototype.hasOwnProperty.call(obj, 'email') ||
            Object.prototype.hasOwnProperty.call(obj, 'sourceUrl') ||
            Object.prototype.hasOwnProperty.call(obj, 'optOutPageUrl'))) {
          return toResult(obj);
        }
      } catch (e) { /* keep looking */ }
    }
    return null;
  }
}


/**
 * Saved lookup results expire: a saved email can go stale (or turn
 * out wrong), and there is no manual correction any more — the add-on
 * never shows a manual email box — so a saved result must re-check
 * itself automatically. A found result lasts 7 days: repeat
 * mailpieces from the same sender within a week do not re-query, and
 * a wrong saved result corrects itself within a week. A page-only or
 * not-found result lasts only 24 hours: it cost two searches to learn
 * nothing, so it is worth remembering for the day — reopening the
 * same digest card does not burn the quota again — but a company that
 * publishes an email tomorrow should not wait a week to be found. A
 * missing timestamp means the entry predates expiry tracking, so it is
 * treated as expired too.
 */
const LOOKUP_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const LOOKUP_NEGATIVE_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

// Lookup cache entries are small (a few hundred bytes each), but
// UserProperties caps at 500 KB total, so the store is pruned on
// every write (see pruneLookupCache_).
const LOOKUP_CACHE_MAX_ENTRIES = 100;

function getLookupCache_(senderKey) {
  try {
    const raw = PropertiesService.getUserProperties().getProperty(PROP_KEYS.LOOKUP_CACHE_PREFIX + senderKey);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !obj.savedAt) return null;
    const age = Date.now() - obj.savedAt;
    if (obj.status === 'found') {
      if (!obj.email || age > LOOKUP_CACHE_MAX_AGE_MS) return null;
    } else if (obj.status === 'page_only' || obj.status === 'not_found') {
      if (age > LOOKUP_NEGATIVE_CACHE_MAX_AGE_MS) return null;
    } else {
      return null;
    }
    return obj;
  } catch (err) {
    return null;
  }
}

function setLookupCache_(senderKey, result) {
  pruneLookupCache_();
  try {
    PropertiesService.getUserProperties().setProperty(
      PROP_KEYS.LOOKUP_CACHE_PREFIX + senderKey,
      JSON.stringify({ status: result.status, email: result.email || '', sourceUrl: result.sourceUrl || '', pageUrl: result.pageUrl || '', message: '', cached: false, upgraded: !!result.upgraded, savedAt: Date.now() })
    );
  } catch (err) {
    // Cache is best-effort; a failure here must not break the lookup.
  }
}

/**
 * Keeps the lookup cache inside UserProperties from growing toward
 * the 500 KB quota: on every write, expired entries go first, then
 * the oldest entries, until the store is under LOOKUP_CACHE_MAX_ENTRIES
 * (so the write that follows still fits under the cap). Only values
 * that look like a cached lookup — a JSON object with a recognized
 * status ('found', 'page_only', 'not_found') and a numeric savedAt —
 * are cache entries and can be pruned. Anything else under the
 * DU_LOOKUP_ prefix (the saved API key, a future setting) is not a
 * cache entry and is never touched, whatever its value looks like.
 * Best-effort — a failure here must not break the lookup.
 */
function pruneLookupCache_() {
  try {
    const props = PropertiesService.getUserProperties();
    const all = props.getProperties();
    const keys = Object.keys(all).filter(function (k) {
      // Cache entries only: the API key shares the DU_LOOKUP_ prefix
      // and must never be pruned.
      return k.indexOf(PROP_KEYS.LOOKUP_CACHE_PREFIX) === 0 && k !== PROP_KEYS.LOOKUP_API_KEY;
    });
    const entries = keys.map(function (k) {
      let savedAt = 0;
      let status = '';
      try {
        const obj = JSON.parse(all[k]);
        savedAt = (obj && obj.savedAt) || 0;
        status = (obj && obj.status) || '';
      } catch (e) { /* not a cache entry */ }
      return { key: k, savedAt: savedAt, status: status };
    }).filter(function (e) {
      // A cache entry is a stored lookup result: a recognized status
      // and a numeric timestamp. Anything else under the prefix — the
      // API key, a future setting, a stray value — is not a cache
      // entry and is never pruned.
      return (e.status === 'found' || e.status === 'page_only' || e.status === 'not_found') &&
        typeof e.savedAt === 'number' && e.savedAt > 0;
    });
    if (entries.length <= LOOKUP_CACHE_MAX_ENTRIES) return;
    const now = Date.now();
    const maxAgeFor = function (status) {
      return status === 'found' ? LOOKUP_CACHE_MAX_AGE_MS : LOOKUP_NEGATIVE_CACHE_MAX_AGE_MS;
    };
    const expired = entries.filter(function (e) {
      return now - e.savedAt > maxAgeFor(e.status);
    });
    expired.forEach(function (e) { props.deleteProperty(e.key); });
    const remaining = entries.filter(function (e) { return expired.indexOf(e) === -1; });
    remaining.sort(function (a, b) { return a.savedAt - b.savedAt; });
    while (remaining.length >= LOOKUP_CACHE_MAX_ENTRIES) {
      props.deleteProperty(remaining.shift().key);
    }
  } catch (err) { /* pruning is best-effort */ }
}

/* ==========================================================================
 * CARD UI BUILDERS
 * ========================================================================== */

/**
 * One-line card shown on any non-Informed Delivery email message.
 *
 * @return {CardService.Card}
 */
function buildNonDigestCard_() {
  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Postal Unsubscriber'))
    .addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText(
          'This add-on only works on USPS Informed Delivery daily digest emails (from email.informeddelivery.usps.com, or from USPS with a subject starting with "Your Daily Digest").'
        )
      )
    )
    .build();
}

/**
 * Homepage card shown when no email is open.
 *
 * @return {CardService.Card}
 */
function buildHomepageCard_() {
  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Postal Unsubscriber')
        .setSubtitle('USPS Informed Delivery helper')
    )
    .addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText(
          'Open a USPS Informed Delivery daily digest email (from email.informeddelivery.usps.com, or from USPS with a subject starting with "Your Daily Digest") to inspect senders and create opt-out requests.'
        )
      )
    );

  return card.build();
}

/**
 * Email Lookup card, opened from the add-on's ⋮ menu. This is where the
 * optional Gemini API key (BYOK) lives now — it used to sit on the home
 * card. Same section, same behavior: the key is stored in the user's own
 * User Properties, never pre-filled, only a status line.
 *
 * @return {CardService.Card}
 */
function buildLookupCard_() {
  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Email Lookup')
        .setSubtitle('Your own Gemini API key')
    );

  // Optional email lookup settings (BYOK): the user's own Gemini API key,
  // stored in their own User Properties. Never pre-filled; only a status line.
  const lookupKeySet = !!getLookupApiKey_();
  const lookupSection = CardService.newCardSection()
    .setHeader('Email Lookup')
    .addWidget(
      CardService.newTextParagraph().setText(
        'The email lookup searches the web for a company\'s published contact email when an opt-out card opens. ' +
        'Every address it finds is labeled "Found by search, not checked" — the add-on never opens the company\'s site to verify it, so check it yourself before using it. ' +
        'Opening a digest also sends text read from envelopes to Gemini to identify the sender, once your key, name, and address are all saved — the add-on tries to remove your saved name and address from that text first, but it may include other names on the mail. ' +
        'It needs your own Gemini API key (get one at Google AI Studio; the key needs billing enabled for Search grounding, ' +
        'which includes 5,000 free grounded searches a month). The key is stored privately in your own account settings and is only sent to Google\'s Gemini API when the add-on searches for a contact email. ' +
        (lookupKeySet ? '<b>Status: key saved.</b>' : '<b>Status: no key set.</b>')
      )
    );
  // Once a key is saved, hide the input box and Save button — there is
  // nothing left to type. Clear Saved Key stays so the key can be removed.
  if (!lookupKeySet) {
    lookupSection
      .addWidget(
        CardService.newTextInput()
          .setFieldName('lookupApiKey')
          .setTitle('Gemini API Key')
          .setHint('Paste your key here to save it')
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Save Gemini API Key')
          .setOnClickAction(CardService.newAction().setFunctionName('handleSaveLookupKeyClick'))
      );
  }
  if (lookupKeySet) {
    lookupSection.addWidget(
      CardService.newTextButton()
        .setText('Clear Saved Key')
        .setOnClickAction(CardService.newAction().setFunctionName('handleClearLookupKeyClick'))
    );
  }
  card.addSection(lookupSection);

  return card.build();
}

/**
 * Builds the primary card for an open USPS Informed Delivery daily digest.
 *
 * @param {Object} digestData
 * @param {Object} messageMeta
 * @return {CardService.Card}
 */
// USPS's own digest promos are not mail: the Postal Inspection Service
// holiday-safety ad and the Postal Store ad, for example, are USPS
// advertising itself inside the digest. There is no sender to opt out
// from — the only way to stop these is to unsubscribe from Informed
// Delivery. Only USPS's own names match here; real mail from a named
// sender keeps its Opt out button.
function isUspsHouseSender_(name) {
  const n = String(name || '').trim().toLowerCase().replace(/\./g, '');
  return n === 'usps' ||
    n === 'usps postal store' ||
    n === 'usps informed delivery' ||
    n === 'informed delivery' ||
    n === 'us postal service' ||
    n === 'us postal inspection service' ||
    n === 'united states postal service' ||
    n === 'united states postal inspection service';
}

function buildDigestCard_(digestData, messageMeta) {
  // Enrich unnamed scans with confirmed OCR results — from an earlier
  // Opt out tap, or from the auto-identify that runs when the digest
  // opens (see identifyUnnamedScans_): a distinctive-alias sender match
  // gives the piece a real company name, and the OCR return address and
  // junk indicia carry over too. Without this, the opt-out flow would
  // use "Envelope Scan #N" as the company name.
  for (let i = 0; i < digestData.mailpieces.length; i++) {
    const piece = digestData.mailpieces[i];
    if (!piece.isRealScan || !piece.scanFilename) continue;
    const hint = getOcrSenderHint_(messageMeta.messageId, piece.scanFilename);
    if (!hint) continue;
    // The name and the return address come off the scan only when the
    // digest did not name the piece: a sender the digest already named
    // is kept as-is.
    if (!piece.hasExplicitSender) {
      if (hint.senderName) {
        piece.senderName = hint.senderName;
        piece.hasExplicitSender = true;
        piece.senderFromOcr = true;
      }
      if (hint.returnAddress) {
        // The address read off this envelope supersedes the slice-guessed
        // one: the digest slice can bleed in a neighbouring piece's address.
        piece.returnAddress = hint.returnAddress;
      }
    }
    // The class lands from the hint whether the digest named the piece
    // or not: a named scan (Dec 18, 2026: "Capital One" over its real
    // scan) is read for its class on open just like an unnamed one.
    if (hint.isJunk && !piece.isJunk) {
      piece.isJunk = hint.isJunk;
      piece.isCurrentResident = hint.isCurrentResident;
      piece.isPrstStd = hint.isPrstStd;
      piece.isNonprofit = hint.isNonprofit;
      piece.junkReasons = hint.junkReasons;
    }
    if (hint.mailClass && !piece.mailClass) {
      piece.mailClass = hint.mailClass;
    }
  }

  // Ads are not shown at all: an "Advertiser Campaign" piece is
  // ride-along ad art, not a piece of mail, and neither is a promo from
  // USPS itself (e.g. the Postal Inspection Service holiday-safety ad,
  // the Postal Store ad). They used to render with a note instead of an
  // Opt out button; now they are dropped from the list entirely, so the
  // subtitle count is the visible-mailpiece count — not USPS's count
  // from the digest HTML, which counts the ad as a mailpiece.
  //
  // A real envelope scan is never dropped as a house ad, even when it
  // is from USPS itself: a First-Class letter from the Postmaster is
  // mail addressed to him, not a promo. (Nov 13, 2026: the digest's one
  // real piece was a First-Class letter from the local Postmaster, and
  // the auto-identify named it "United States Postal Service" — the old
  // filter dropped it and the card read "0 mailpieces".) A house sender
  // is dropped only when the piece is ad art, i.e. not a real scan.
  const visibleMailpieces = digestData.mailpieces.filter(function (piece) {
    if (piece.senderName === 'Advertiser Campaign') return false;
    if (!piece.isRealScan && isUspsHouseSender_(piece.senderName)) return false;
    return true;
  });

  // The subtitle count is the visible count, for the same reason: USPS's
  // total-mailpieces number counts an ad as a mailpiece, so it would say
  // "2 mailpieces" above a list of one.
  const subtitle =
    visibleMailpieces.length + ' mailpiece' + (visibleMailpieces.length === 1 ? '' : 's');

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Postal Unsubscriber')
        .setSubtitle(subtitle)
    );

  // Mailpieces section — no header: the count lives only in the card
  // subtitle above ("N mailpieces"), not in a "Mailpieces (N)" header.
  // No kind label either, and no scan filename: a piece shows its
  // sender name only when it has a real one. An unnamed scan shows just
  // its image and the Opt out button — no "Real Envelope Scan
  // (1022494624-036.jpg)" line and no "Envelope Scan #N" heading.
  const mailSection = CardService.newCardSection();

  if (visibleMailpieces.length === 0) {
    mailSection.addWidget(
      CardService.newTextParagraph().setText('No mailpieces in this digest.')
    );
  } else {
    for (let i = 0; i < visibleMailpieces.length; i++) {
      const piece = visibleMailpieces[i];

      if (i > 0) {
        mailSection.addWidget(CardService.newDivider());
      }

      const hasRealName = piece.senderName &&
        !/^Envelope Scan #/i.test(piece.senderName) &&
        piece.senderName !== 'Advertiser Campaign';
      if (hasRealName) {
        mailSection.addWidget(
          CardService.newDecoratedText()
            .setText('<b>' + escapeHtml_(piece.senderName) + '</b>')
            .setWrapText(true)
        );
      }

      // Show real scan image only when it is a real scan and bytes are available
      if (piece.isRealScan && piece.imageDataUrl) {
        mailSection.addWidget(
          CardService.newImage()
            .setImageUrl(piece.imageDataUrl)
            .setAltText('Envelope scan for ' + piece.senderName)
        );
      } else if (piece.isRealScan && !piece.imageDataUrl) {
        mailSection.addWidget(
          CardService.newTextParagraph().setText(
            '<i>Real scan detected, no inline image attachment loaded.</i>'
          )
        );
      }

      // Mail-class label: the piece's class as plain text —
      // "USPS Marketing Mail", "Nonprofit", "First-Class Mail",
      // "Priority Mail", "Priority Mail Express", "USPS Ground Advantage",
      // "Media Mail", "Library Mail", "Bound Printed Matter",
      // "Parcel Select", "USPS Connect Local", "Periodicals", with
      // "; Certified Mail" appended when certified
      // (DMM 202.3 / 243.3.1.1 / 604.5.3.5a) —
      // no JUNK indicator. Every real scan carries one when the indicia
      // could be read, from the digest text or the scan; a piece with no
      // label (e.g. addressed only to "or Current Resident") shows no
      // line at all, and the note about Current Resident mail lives on
      // the Registries card.
      if (piece.mailClass) {
        mailSection.addWidget(CardService.newTextParagraph().setText(
          escapeHtml_(piece.mailClass) + '.'
        ));
      }

      // One tap does it all: for a real envelope scan with no return
      // address yet, tapping Opt out first reads the address off the
      // scan (Drive OCR) — see handleOptOutClick — instead of offering
      // a second button for it.
      const optOutParams = {
        senderName: String(piece.senderName),
        hasExplicitSender: piece.hasExplicitSender ? 'true' : 'false',
        senderFromOcr: piece.senderFromOcr ? 'true' : 'false',
        returnAddress: String(piece.returnAddress || ''),
        isJunk: piece.isJunk ? 'true' : 'false',
        isCurrentResident: piece.isCurrentResident ? 'true' : 'false',
        mailClass: String(piece.mailClass || ''),
        isRealScan: piece.isRealScan ? 'true' : 'false',
        messageId: String(messageMeta.messageId || ''),
        // Carried so Opt out can read the return address off the scan
        // itself when the digest gave none — no second button for it.
        scanFilename: String(piece.scanFilename || '')
      };

      mailSection.addWidget(
        CardService.newButtonSet()
          .addButton(
            CardService.newTextButton()
              .setText('Opt out')
              .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('handleOptOutClick')
                  .setParameters(optOutParams)
              )
          )
      );
    }
  }
  card.addSection(mailSection);

  // A piece with a real scan is one the bulk and selected runs can
  // read and look up; an ads-only digest has none.
  const scannable = visibleMailpieces.filter(function (piece) {
    return piece.isRealScan && piece.scanFilename;
  });

  // Pick-and-choose opt-out: with two or more scannable pieces, a
  // checkbox per piece lets the user opt out from some of them but
  // not all — the middle ground between the per-piece Opt out button
  // and "Opt out from all". One scan, or an ads-only digest, has
  // nothing to choose between, so there is no section then. The
  // checkbox value is the scan filename; the label is the sender
  // name when one is known, otherwise the piece's position in the
  // list ("Unnamed scan 2") — the filename itself never shows on
  // the card (the Dec 25 card cleanup: no jpeg information).
  if (scannable.length >= 2) {
    const selectSection = CardService.newCardSection();
    const selection = CardService.newSelectionInput()
      .setType(CardService.SelectionInputType.CHECK_BOX)
      .setFieldName('selectedScans');
    scannable.forEach(function (piece, i) {
      const hasRealName = piece.senderName &&
        !/^Envelope Scan #/i.test(piece.senderName) &&
        piece.senderName !== 'Advertiser Campaign';
      selection.addItem(
        hasRealName ? piece.senderName : 'Unnamed scan ' + (i + 1),
        String(piece.scanFilename || ''),
        false
      );
    });
    selectSection.addWidget(selection);
    selectSection.addWidget(
      CardService.newButtonSet()
        .addButton(
          CardService.newTextButton()
            .setText('Opt out from selected')
            .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('handleSelectedOptOutClick')
                .setParameters({
                  messageId: String(messageMeta.messageId || '')
                })
            )
        )
    );
    card.addSection(selectSection);
  }

  // One tap opts out from every visible scan: "Opt out from all"
  // runs the same OCR + lookup + draft pipeline as the per-piece
  // Opt out button, one piece at a time, and reports each outcome.
  // Its own section, shown only when at least one visible piece has
  // a real scan. The per-piece Opt out buttons are untouched.
  if (scannable.length > 0) {
    const bulkSection = CardService.newCardSection();
    bulkSection.addWidget(
      CardService.newButtonSet()
        .addButton(
          CardService.newTextButton()
            .setText('Opt out from all')
            .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('handleBulkOptOutClick')
                .setParameters({
                  messageId: String(messageMeta.messageId || '')
                })
            )
        )
    );
    card.addSection(bulkSection);
  }

  return card.build();
}

/* ==========================================================================
 * BULK OPT-OUT ("Opt out from all")
 * ========================================================================== */

// Bulk opt-out: pieces already handled are remembered for 1 day, so a
// "Continue" tap — or a second tap on the same digest — never drafts
// twice for the same piece. The record is per scan filename, keyed by
// message id, in the per-user cache.
var BULK_OPT_OUT_TTL_SECONDS = 86400; // 1 day

// A card action must answer within ~30 seconds, and a fresh piece
// costs an OCR plus up to two Gemini calls — so the bulk run stops
// starting new pieces after ~25 seconds. The rest are listed as not
// yet processed and wait for a Continue tap.
var BULK_OPT_OUT_TIME_BUDGET_MS = 25000;

function bulkProcessedKey_(messageId) {
  return 'DU_BULK_' + messageId;
}

/**
 * Pieces already handled by a bulk run on this digest: a map from
 * lower-cased scan filename to the recorded outcome ({status,
 * senderName, email, pageUrl, message}). An older plain list of
 * filenames reads back as status 'already'.
 *
 * @param {string} messageId
 * @return {Object}
 */
function getBulkProcessed_(messageId) {
  try {
    const raw = CacheService.getUserCache().get(bulkProcessedKey_(messageId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const map = {};
      parsed.forEach(function (f) {
        if (f) map[String(f).toLowerCase()] = { status: 'already' };
      });
      return map;
    }
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (err) { /* fall through: nothing processed yet */ }
  return {};
}

function setBulkProcessed_(messageId, processed) {
  try {
    CacheService.getUserCache().put(
      bulkProcessedKey_(messageId),
      JSON.stringify(processed || {}),
      BULK_OPT_OUT_TTL_SECONDS
    );
  } catch (err) {
    // Cache is best-effort; a failure here must not break the tap.
  }
}

/**
 * Runs one visible real-scan mailpiece through the same pipeline the
 * per-piece Opt out button uses: OCR via ocrScanByFilename_ when the
 * return address or sender name is missing (6-hour cache), identify
 * the sender (digest name, OCR, or remembered name), then the Gemini
 * email lookup (7-day cache). A found email drafts immediately with
 * the same subject and body as the individual flow — drafts only,
 * nothing is ever sent. A piece with no email but an opt-out page is
 * web-form-only; a piece with no sender name at all is unidentified.
 *
 * @param {string} messageId
 * @param {Object} piece A parsed mailpiece (see parseDigestHtml).
 * @param {{name: string, address: string}} profile Saved user profile.
 * @return {{scanFilename: string, senderName: string, status: string,
 *     email: string, pageUrl: string, message: string}}
 *   status: 'draft' | 'page_only' | 'not_found' | 'unidentified' | 'error'
 */
function processBulkPiece_(messageId, piece, profile) {
  const outcome = {
    scanFilename: piece.scanFilename || '',
    senderName: piece.senderName || '',
    status: '',
    email: '',
    pageUrl: '',
    message: ''
  };

  let senderName = piece.senderName || '';
  let hasExplicitSender = !!piece.hasExplicitSender;
  let returnAddress = piece.returnAddress || '';

  // Same as the individual Opt out tap: read the scan first when the
  // return address or the sender name is missing.
  if (piece.isRealScan && (!returnAddress || !hasExplicitSender) && piece.scanFilename) {
    try {
      const ocr = ocrScanByFilename_(messageId, piece.scanFilename, !hasExplicitSender);
      if (ocr.text) {
        if (ocr.returnAddress) returnAddress = ocr.returnAddress;
        if (!hasExplicitSender && ocr.matchedSender) {
          senderName = ocr.matchedSender;
          hasExplicitSender = true;
        }
      }
    } catch (err) {
      Logger.log('Bulk opt-out OCR skipped for ' + piece.scanFilename + ': ' + err);
    }
  }

  const named = hasExplicitSender && senderName &&
    !/^Envelope Scan #/i.test(senderName) && senderName !== 'Advertiser Campaign';
  if (!named) {
    outcome.senderName = senderName;
    outcome.status = 'unidentified';
    return outcome;
  }
  outcome.senderName = senderName;

  let lookup;
  try {
    lookup = lookupCompanyEmail_(senderName, returnAddress);
  } catch (err) {
    outcome.status = 'error';
    outcome.message = 'Lookup failed: ' + err.message;
    return outcome;
  }

  if (lookup.status === 'found') {
    const subject = 'Request to Remove Name and Address from Direct Mail List';
    const body = buildOptOutEmailBody_(senderName, profile.name, profile.address);
    try {
      GmailApp.createDraft(lookup.email, subject, body);
    } catch (err) {
      outcome.status = 'error';
      outcome.message = 'Draft failed: ' + err.message;
      return outcome;
    }
    outcome.status = 'draft';
    outcome.email = lookup.email;
    return outcome;
  }
  if (lookup.status === 'page_only') {
    outcome.status = 'page_only';
    outcome.pageUrl = lookup.pageUrl || '';
    return outcome;
  }
  if (lookup.status === 'not_found') {
    outcome.status = 'not_found';
    return outcome;
  }
  // 'no_key' cannot happen — the handler checks the key first — and
  // anything else is a failure, not a result.
  outcome.status = 'error';
  outcome.message = lookup.message || 'Lookup failed.';
  return outcome;
}

/**
 * Runs "Opt out from all" over one digest: re-parses the digest from
 * the message id to get the pieces fresh, then works through the
 * visible real scans in digest order, skipping pieces already handled
 * in this bulk run (recorded outcomes are listed again, never
 * re-drafted) and stopping before the time budget runs out — the
 * pieces left over are listed as not yet processed for a Continue tap.
 * Ads and house promos are already excluded from the visible pieces;
 * junk/marketing pieces are included — they are what opt-outs are for.
 *
 * @param {string} messageId
 * @param {{name: string, address: string}} profile Saved user profile.
 * @param {number=} timeBudgetMs Override for the per-run time budget
 *     (tests pass 0 to force everything pending).
 * @param {string[]=} onlyFilenames When given, only pieces whose scan
 *     filename matches (case-insensitively) are processed; when
 *     omitted, every visible real scan is processed.
 * @return {{results: Array, draftsCreated: number, pending: number,
 *     total: number}}
 */
function runBulkOptOut_(messageId, profile, timeBudgetMs, onlyFilenames) {
  const budget = (typeof timeBudgetMs === 'number') ? timeBudgetMs : BULK_OPT_OUT_TIME_BUDGET_MS;
  const startedAt = Date.now();

  const message = GmailApp.getMessageById(messageId);
  const digestData = parseDigestMessage_(message);
  const visibleMailpieces = digestData.mailpieces.filter(function (piece) {
    if (piece.senderName === 'Advertiser Campaign') return false;
    if (!piece.isRealScan && isUspsHouseSender_(piece.senderName)) return false;
    return true;
  });
  const allowed = (Array.isArray(onlyFilenames) && onlyFilenames.length > 0)
    ? onlyFilenames.map(function (f) { return String(f).toLowerCase(); })
    : null;
  const pieces = visibleMailpieces.filter(function (piece) {
    if (!piece.isRealScan || !piece.scanFilename) return false;
    if (allowed && allowed.indexOf(String(piece.scanFilename).toLowerCase()) === -1) return false;
    return true;
  });

  const processed = getBulkProcessed_(messageId);
  const results = [];
  let draftsCreated = 0;
  let pending = 0;

  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const key = String(piece.scanFilename).toLowerCase();

    // Already handled in this bulk run (or an earlier one): list the
    // recorded outcome, never draft twice.
    if (processed[key]) {
      const prev = processed[key];
      results.push({
        scanFilename: piece.scanFilename,
        senderName: prev.senderName || piece.senderName || '',
        status: prev.status || 'already',
        email: prev.email || '',
        pageUrl: prev.pageUrl || '',
        message: prev.message || ''
      });
      if (prev.status === 'draft') draftsCreated++;
      continue;
    }

    // Time budget: stop starting new pieces once the budget is used
    // up (>=, so a zero budget starts nothing even when the check
    // lands in the same millisecond the run started) so the card
    // action answers inside its ~30s limit. The rest wait for
    // Continue — they are not recorded as processed.
    if (Date.now() - startedAt >= budget) {
      results.push({
        scanFilename: piece.scanFilename,
        senderName: piece.senderName || '',
        status: 'pending',
        email: '',
        pageUrl: '',
        message: ''
      });
      pending++;
      continue;
    }

    const outcome = processBulkPiece_(messageId, piece, profile);
    // An error outcome is never recorded as processed: a rate limit
    // or other transient failure stays retryable — a resume or a
    // repeat tap re-processes the piece instead of listing the old
    // error and skipping it. Drafts, web-form-only, not-found, and
    // unidentified outcomes are terminal and stay recorded.
    if (outcome.status !== 'error') {
      processed[key] = {
        status: outcome.status,
        senderName: outcome.senderName,
        email: outcome.email || '',
        pageUrl: outcome.pageUrl || '',
        message: outcome.message || ''
      };
      setBulkProcessed_(messageId, processed);
    }
    results.push(outcome);
    if (outcome.status === 'draft') draftsCreated++;
  }

  return { results: results, draftsCreated: draftsCreated, pending: pending, total: pieces.length };
}

/**
 * Builds the bulk results card: one line per visible scan with its
 * outcome, a header counting the drafts created, and the "nothing
 * was sent" line. A Continue button appears while pieces remain
 * unprocessed; Back to digest pops back to the digest card.
 *
 * @param {{results: Array, draftsCreated: number, pending: number,
 *     total: number, error?: string}} result
 * @param {string} messageId
 * @param {string[]=} selectedFilenames The selection this run was
 *     limited to (empty/absent means all pieces); carried on the
 *     Continue button so a resume keeps the same selection.
 * @return {CardService.Card}
 */
function buildBulkOptOutResultCard_(result, messageId, selectedFilenames) {
  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle(bulkRunTitle_(selectedFilenames))
        .setSubtitle(result.draftsCreated + ' draft' + (result.draftsCreated === 1 ? '' : 's') + ' created' +
          (result.pending > 0 ? ' · ' + result.pending + ' not yet processed' : ''))
    );

  const section = CardService.newCardSection();

  if (result.error) {
    section.addWidget(
      CardService.newTextParagraph().setText(result.error)
    );
  }

  (result.results || []).forEach(function (r) {
    const name = (r.senderName && !/^Envelope Scan #/i.test(r.senderName))
      ? r.senderName : 'Unnamed scan';
    let line = '<b>' + escapeHtml_(name) + '</b> — ';
    if (r.status === 'draft') {
      line += 'Draft created' + (r.email ? ' — ' + escapeHtml_(r.email) + ' — check this address first' : '');
    } else if (r.status === 'page_only') {
      line += 'Web form only — no published email';
    } else if (r.status === 'not_found') {
      line += 'No email found';
    } else if (r.status === 'unidentified') {
      line += "Couldn't identify the sender — no opt-out action for this piece";
    } else if (r.status === 'pending') {
      line += 'Not yet processed — tap Continue';
    } else if (r.status === 'already') {
      line += 'Already processed';
    } else {
      line += 'Error: ' + escapeHtml_(r.message || 'lookup failed');
    }
    section.addWidget(CardService.newTextParagraph().setText(line));
    if (r.status === 'page_only' && r.pageUrl) {
      section.addWidget(
        CardService.newTextButton()
          .setText('Open Opt-Out Page — ' + name)
          .setOpenLink(CardService.newOpenLink().setUrl(r.pageUrl))
      );
    }
  });

  section.addWidget(
    CardService.newTextParagraph().setText('Drafts are in your Gmail Drafts — nothing was sent.')
  );

  const buttons = CardService.newButtonSet();
  if (result.pending > 0) {
    // Continue resumes the same run — with the same selection, when
    // this run had one — so it never drafts for an unselected piece.
    const continueParams = { messageId: String(messageId || '') };
    if (Array.isArray(selectedFilenames) && selectedFilenames.length > 0) {
      continueParams.selectedFilenames = selectedFilenames.join(',');
    }
    buttons.addButton(
      CardService.newTextButton()
        .setText('Continue')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('handleBulkOptOutClick')
            .setParameters(continueParams)
        )
    );
  }
  buttons.addButton(
    CardService.newTextButton()
      .setText('Back to digest')
      .setOnClickAction(CardService.newAction().setFunctionName('handleBulkBackToDigest'))
  );
  section.addWidget(buttons);

  card.addSection(section);
  return card.build();
}

/**
 * Handler for the digest card's "Opt out from all" button — and for
 * the results card's Continue button: runs the bulk pipeline over the
 * digest and pushes the results card on top of the digest card, so
 * the digest is one tap back. Drafts only — nothing is ever sent.
 * When e.parameters.selectedFilenames carries a comma-joined list
 * (a selected run, or its Continue tap), only those scans are
 * processed; without it, every visible scan is. The saved name and
 * address and the Gemini key are checked first: without them there
 * is nothing to draft with or look up, so a short card says so
 * instead of starting the run.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleBulkOptOutClick(e) {
  const params = (e && e.parameters) || {};
  const messageId = String(params.messageId || '');
  // A Continue tap on a selected run carries the selection along;
  // without it the run covers every visible scan.
  const onlyFilenames = parseSelectedFilenamesParam_(params.selectedFilenames);

  const accessToken = getGmailAccessToken_(e);
  if (accessToken) {
    GmailApp.setCurrentMessageAccessToken(accessToken);
  }

  const profile = getUserProfile_();
  if (!profile.name || !profile.address) {
    const card = CardService.newCardBuilder()
      .setHeader(
        CardService.newCardHeader()
          .setTitle(bulkRunTitle_(onlyFilenames))
          .setSubtitle('Mailing info needed first')
      );
    const section = CardService.newCardSection();
    section.addWidget(
      CardService.newTextParagraph().setText(
        'Opting out needs your name and mailing address first — the drafts are addressed with them. Save them once and the drafts are ready to review.'
      )
    );
    section.addWidget(
      CardService.newTextButton()
        .setText('Set Name & Address')
        .setOnClickAction(CardService.newAction().setFunctionName('handleOpenMailingAddressCard'))
    );
    section.addWidget(
      CardService.newTextButton()
        .setText('Back to digest')
        .setOnClickAction(CardService.newAction().setFunctionName('handleBulkBackToDigest'))
    );
    card.addSection(section);
    return CardService.newActionResponseBuilder()
      .setNavigation(CardService.newNavigation().pushCard(card.build()))
      .build();
  }

  if (!getLookupApiKey_()) {
    const card = CardService.newCardBuilder()
      .setHeader(
        CardService.newCardHeader()
          .setTitle(bulkRunTitle_(onlyFilenames))
          .setSubtitle('Gemini API key needed')
      );
    const section = CardService.newCardSection();
    section.addWidget(
      CardService.newTextParagraph().setText(
        'Opting out needs your own Gemini API key. Add it from the add-on\'s ⋮ menu — "Email Lookup" — it is stored privately in your own account settings and is only sent to Google\'s Gemini API when the add-on searches for a contact email.'
      )
    );
    section.addWidget(
      CardService.newTextButton()
        .setText('Open Email Lookup')
        .setOnClickAction(CardService.newAction().setFunctionName('handleOpenLookupCard'))
    );
    section.addWidget(
      CardService.newTextButton()
        .setText('Back to digest')
        .setOnClickAction(CardService.newAction().setFunctionName('handleBulkBackToDigest'))
    );
    card.addSection(section);
    return CardService.newActionResponseBuilder()
      .setNavigation(CardService.newNavigation().pushCard(card.build()))
      .build();
  }

  let result;
  try {
    result = runBulkOptOut_(messageId, profile, undefined, onlyFilenames);
  } catch (err) {
    result = { results: [], draftsCreated: 0, pending: 0, total: 0, error: 'Bulk opt-out failed: ' + err.message };
  }

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildBulkOptOutResultCard_(result, messageId, onlyFilenames)))
    .build();
}

/**
 * Handler for the bulk results card's "Back to digest" button: pops
 * the results card, revealing the digest card underneath.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleBulkBackToDigest(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().popCard())
    .build();
}

/**
 * Title for a bulk run's cards: "Opt out from selected" when the run
 * is limited to a checkbox selection, "Opt out from all" otherwise.
 *
 * @param {string[]|null} onlyFilenames
 * @return {string}
 */
function bulkRunTitle_(onlyFilenames) {
  return (Array.isArray(onlyFilenames) && onlyFilenames.length > 0)
    ? 'Opt out from selected' : 'Opt out from all';
}

/**
 * Normalizes a CHECK_BOX SelectionInput value from the event form
 * input: an array of selected values stays an array, a single string
 * becomes a one-item array, and a missing or empty value becomes an
 * empty array.
 *
 * @param {*} value e.formInput.selectedScans
 * @return {string[]}
 */
function normalizeSelectedScans_(value) {
  if (Array.isArray(value)) {
    return value.filter(function (v) { return !!v; }).map(String);
  }
  if (value === undefined || value === null || value === '') return [];
  return [String(value)];
}

/**
 * Parses the selectedFilenames action parameter (comma-joined scan
 * filenames, carried on the results card's Continue button): null
 * when absent or empty, so the run covers all pieces.
 *
 * @param {*} param e.parameters.selectedFilenames
 * @return {string[]|null}
 */
function parseSelectedFilenamesParam_(param) {
  if (param === undefined || param === null) return null;
  const names = String(param).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return names.length > 0 ? names : null;
}

/**
 * Handler for the digest card's "Opt out from selected" button:
 * runs the bulk pipeline over only the checked pieces. With nothing
 * checked, a notification says so and nothing is drafted. Otherwise
 * it hands the normalized selection to the bulk handler as an action
 * parameter and lets that path run it — the same gates, time budget,
 * processed record, and results card.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleSelectedOptOutClick(e) {
  const formInput = (e && e.formInput) || {};
  const selected = normalizeSelectedScans_(formInput.selectedScans);
  if (selected.length === 0) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Select at least one mailpiece first.'))
      .build();
  }
  const nextEvent = Object.assign({}, e || {});
  nextEvent.parameters = Object.assign({}, (e && e.parameters) || {}, { selectedFilenames: selected.join(',') });
  return handleBulkOptOutClick(nextEvent);
}

/**
 * Adds the "Registries" section with outbound links to the three suppression services.
 *
 * @param {CardService.CardBuilder} cardBuilder
 */
function addRegistriesSection_(cardBuilder) {
  const regSection = CardService.newCardSection()
    .setHeader('Registries (One Registration Reaches Many Senders)');

  regSection.addWidget(
    CardService.newTextParagraph().setText(
      '<b>How mail opt-outs work:</b> There is no universal unsubscribe API and no federal do-not-mail registry. ' +
      'Opt-outs work through the four national registries below or by contacting each sender directly. ' +
      'Removals typically take several weeks (catalogs up to 90 days) because mail runs are pre-printed, and mail from a company you already do business with must go to that company directly. ' +
      'Mail addressed to you by name as "or Current Resident" can be opted out of through the national registries below, or by asking the sender directly.'
    )
  );

  for (let i = 0; i < REGISTRIES.length; i++) {
    const reg = REGISTRIES[i];
    regSection.addWidget(
      CardService.newDecoratedText()
        .setTopLabel(reg.name)
        .setText(reg.description)
        .setWrapText(true)
        .setButton(
          CardService.newTextButton()
            .setText('Open')
            .setOpenLink(CardService.newOpenLink().setUrl(reg.url))
        )
    );
  }

  cardBuilder.addSection(regSection);
}

/**
 * Builds the small form card collecting the user's name and mailing address ONCE.
 *
 * @param {Object} params
 * @return {CardService.Card}
 */
function buildAddressFormCard_(params) {
  const profile = getUserProfile_();
  const nameParts = splitPersonName_(profile.name);
  const addressParts = splitMailingAddress_(profile.address);
  const continueToOptOut = Boolean(params && (params.senderName || params.hasExplicitSender === 'false'));

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Your Name & Mailing Address')
        .setSubtitle('Saved once in your Google account')
    );

  const nameSection = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        'Enter your name and mailing address as it appears on your mail. ' +
        'It is stored privately in your Google Apps Script UserProperties (never sent to any external server) and reused for future opt-out drafts.'
      )
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('firstName')
        .setTitle('First Name')
        .setValue(nameParts.first)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('middleName')
        .setTitle('Middle Name')
        .setValue(nameParts.middle)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('lastName')
        .setTitle('Last Name')
        .setValue(nameParts.last)
    );

  const addressSection = CardService.newCardSection()
    .addWidget(
      CardService.newTextInput()
        .setFieldName('streetAddress')
        .setTitle('Street Address')
        .setValue(addressParts.street)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('apartment')
        .setTitle('Secondary Unit Designator')
        .setHint('e.g. APT B3, STE 200, UNIT 5, REAR, SIDE')
        .setValue(addressParts.apartment)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('city')
        .setTitle('City')
        .setValue(addressParts.city)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('state')
        .setTitle('State')
        .setValue(addressParts.state)
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('zipCode')
        .setTitle('ZIP Code')
        .setValue(addressParts.zip)
    );

  if (continueToOptOut) {
    addressSection.addWidget(
      CardService.newTextButton()
        .setText('Save & Continue to Opt Out')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('handleSaveAddressAndContinue')
            .setParameters({
              senderName: String(params.senderName || ''),
              hasExplicitSender: String(params.hasExplicitSender || 'false'),
              senderFromOcr: String(params.senderFromOcr || 'false'),
              returnAddress: String(params.returnAddress || ''),
              isJunk: String(params.isJunk || 'false'),
              isCurrentResident: String(params.isCurrentResident || 'false'),
              isRealScan: String(params.isRealScan || 'false'),
              messageId: String(params.messageId || ''),
              scanFilename: String(params.scanFilename || ''),
              ocrError: String(params.ocrError || '')
            })
        )
    );
  } else {
    addressSection.addWidget(
      CardService.newTextButton()
        .setText('Save Mailing Info')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('handleSaveProfileOnly')
            .setParameters({ messageId: String((params && params.messageId) || '') })
        )
    );
  }

  card.addSection(nameSection);
  card.addSection(addressSection);
  return card.build();
}

/**
 * Card for an unnamed envelope scan: the digest never named the sender
 * and no OCR match confirmed one. It says so plainly and offers no
 * opt-out action — the user is never asked to type the company name
 * (Jan 2027): without a name there is nothing to look up or address.
 * It shows the return address already found (from the digest text or
 * the OCR tap) for reference.
 *
 * @param {Object} params
 * @return {CardService.Card}
 */
function buildUnnamedSenderCard_(params) {
  const returnAddress = params.returnAddress || '';

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Opt Out: Unnamed Envelope Scan')
        .setSubtitle('Sender could not be identified')
    );

  // The scan OCR failed when Opt out was tapped: say so on the card,
  // with the setup advice, instead of silently opening without an address.
  addOcrErrorNote_(card, params);

  const section = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        'The digest did not name the sender of this envelope, and the sender could not be identified from the scan. ' +
        'There is no opt-out action for this piece.'
      )
    );

  if (returnAddress) {
    section.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('Return address from the envelope')
        .setText(escapeHtml_(returnAddress))
        .setWrapText(true)
    );
  }

  card.addSection(section);
  return card.build();
}

/**
 * Runs the email lookup for a sender and adds the result as a section
 * on the opt-out card, below the return address section. The lookup
 * runs when the card opens — there is no button for it anymore. Every
 * looked-up email is labeled "Found by search, not checked": the
 * add-on never fetches the source or opt-out page, and the warning
 * sentence comes before the draft button.
 *
 * @param {CardService.CardBuilder} cardBuilder
 * @param {string} senderName
 * @param {string} returnAddress
 * @param {Object} profile
 */
function addLookupResultSection_(cardBuilder, senderName, returnAddress, profile) {
  let result;
  try {
    result = lookupCompanyEmail_(senderName, returnAddress);
  } catch (err) {
    result = { status: 'error', email: '', sourceUrl: '', pageUrl: '', message: 'Lookup failed: ' + err.message, cached: false };
  }

  if (result.status === 'no_key') {
    cardBuilder.addSection(CardService.newCardSection()
      .setHeader('Email Lookup')
      .addWidget(
        CardService.newTextParagraph().setText(
          'Email lookup needs your own Gemini API key. Add it from the add-on\'s ⋮ menu — "Email Lookup" — it is stored privately in your own account settings and is only sent to Google\'s Gemini API when the add-on searches for a contact email.'
        )
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Open Email Lookup')
          .setOnClickAction(CardService.newAction().setFunctionName('handleOpenLookupCard'))
      ));
    return result;
  }

  if (result.status === 'no_profile') {
    cardBuilder.addSection(CardService.newCardSection()
      .setHeader('Email Lookup')
      .addWidget(
        CardService.newTextParagraph().setText(
          'Email lookup needs your name and mailing address saved first — the drafts are addressed with them, and Gemini is only called once your key, name, and address are all saved. Add them from the add-on\'s ⋮ menu — "Mailing Address".'
        )
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Open Mailing Address')
          .setOnClickAction(CardService.newAction().setFunctionName('handleOpenMailingAddressCard'))
      ));
    return result;
  }

  if (result.status === 'found') {
    const section = CardService.newCardSection()
      .setHeader('Found by search, not checked')
      .addWidget(
        CardService.newDecoratedText()
          .setTopLabel('Contact email (found by search)')
          .setText(result.email)
          .setWrapText(true)
      )
      .addWidget(
        CardService.newTextParagraph().setText(
          'Found by search, not checked. The add-on did not check this address on the company\'s site.' +
          (result.cached ? ' (from your saved lookups)' : '')
        )
      );
    if (result.upgraded) {
      section.addWidget(
        CardService.newTextParagraph().setText(
          'Note: a link arrived as http:// and was upgraded to https://.'
        )
      );
    }
    section.addWidget(
        CardService.newTextButton()
          .setText('Open Source Page')
          .setOpenLink(CardService.newOpenLink().setUrl(result.sourceUrl))
      );
    if (result.pageUrl) {
      section.addWidget(
        CardService.newTextButton()
          .setText('Open Opt-Out Page')
          .setOpenLink(CardService.newOpenLink().setUrl(result.pageUrl))
      );
    }
    section.addWidget(
        CardService.newTextParagraph().setText(
          'Check this address on the company\'s site first. The draft includes your name and home address.'
        )
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Use This Email')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setComposeAction(
            CardService.newAction()
              .setFunctionName('handleCreateOptOutDraft')
              .setParameters({
                recipient: result.email,
                senderName: senderName,
                userName: profile.name,
                userAddress: profile.address
              }),
            CardService.ComposedEmailType.STANDALONE_DRAFT
          )
      );
    cardBuilder.addSection(section);
    return result;
  }

  if (result.status === 'page_only') {
    // An opt-out page, no email: an "Open Opt-Out Page" button — the
    // manifest's match-all wildcard covers any company's page.
    const section = CardService.newCardSection()
      .setHeader('No published email — opt-out page found')
      .addWidget(
        CardService.newTextParagraph().setText(
          'No contact email is published for this company, but an official opt-out page was found.'
        )
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Open Opt-Out Page')
          .setOpenLink(CardService.newOpenLink().setUrl(result.pageUrl))
      );
    if (result.upgraded) {
      section.addWidget(
        CardService.newTextParagraph().setText(
          'Note: a link arrived as http:// and was upgraded to https://.'
        )
      );
    }
    cardBuilder.addSection(section);
    return result;
  }

  if (result.status === 'not_found') {
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        'No published contact email or web opt-out page was found for this company. Try one of the national registries in the add-on\'s ⋮ menu.'
      )
    ));
    return result;
  }

  // 'error'
  // A 429 is a rate limit, not a permissions problem: say so, and
  // remind the user what the limit is (the free key allows about 15
  // requests a minute), to wait a minute, and to tap Opt out again —
  // the failed lookup is never cached (see lookupCompanyEmail_), so
  // nothing is stuck. The re-authorization line is only for auth-type
  // failures (401/403); any other error gets no extra line at all.
  const errorMessage = result.message || 'unknown error';
  let errorText = 'Email lookup failed: ' + escapeHtml_(errorMessage);
  if (errorMessage.indexOf('HTTP 429') !== -1) {
    errorText += ' The Gemini rate limit was hit — the free key allows about 15 requests a minute. Wait a minute and tap Opt out again; nothing is stuck.';
  } else if (errorMessage.indexOf('HTTP 401') !== -1 || errorMessage.indexOf('HTTP 403') !== -1) {
    errorText += ' If this mentions permissions, the project may need re-authorizing with the new scope.';
  }
  cardBuilder.addSection(CardService.newCardSection().addWidget(
    CardService.newTextParagraph().setText(errorText)
  ));
  return result;
}

/**
 * Builds the per-sender opt-out card: shows the return address (from
 * the envelope, used only to identify the company while searching the
 * web for an opt-out page) and runs the email lookup when the card opens.
 *
 * @param {Object} params
 * @return {CardService.Card}
 */
function buildSenderOptOutCard_(params) {
  const profile = getUserProfile_();

  // Resolve the sender name. A digest-named sender or an AI-identified
  // sender counts. A placeholder like
  // "Envelope Scan #N" never does: the email greeting and the contact
  // lookup must never be addressed to a placeholder.
  const named = params.hasExplicitSender === 'true' &&
    params.senderName &&
    !/^Envelope Scan #/i.test(params.senderName) &&
    params.senderName !== 'Advertiser Campaign';
  if (!named) {
    return buildUnnamedSenderCard_(params);
  }
  const senderName = params.senderName;
  const envelopeReturnAddress = params.returnAddress || '';
  const displayReturnAddress = envelopeReturnAddress;

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Opt Out: ' + senderName)
        .setSubtitle('Direct mail / web opt-out')
    );

  // The scan OCR failed when Opt out was tapped: say so on the card,
  // with the setup advice, instead of silently opening without an address.
  addOcrErrorNote_(card, params);

  const mailSection = CardService.newCardSection()
    .setHeader('Email Opt-Out');

  if (displayReturnAddress) {
    mailSection.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('Return / Mailing Address')
        .setText(escapeHtml_(displayReturnAddress))
        .setWrapText(true)
    );
  } else {
    mailSection.addWidget(
      CardService.newTextParagraph().setText(
        '<b>Return address:</b> Not found in the digest text. Check the return address printed on the envelope scan image on the previous card.'
      )
    );
  }

  card.addSection(mailSection);

  // The lookup runs when the card opens and its results land below
  // the return address section — there is no "Find Contact Email"
  // button anymore.
  addLookupResultSection_(card, senderName, displayReturnAddress, profile);

  // The manual "Enter Company Email" box is never shown for any
  // company (Dec 25, 2026): the add-on only ever drafts to an address
  // the search found and labeled "Found by search, not checked". A
  // typed-in address would be a guess, and the lookup — with its
  // second pass — is the way an address gets onto the card.

  return card.build();
}

/* ==========================================================================
 * ACTION HANDLERS
 * ========================================================================== */

// Setup advice for a failed scan OCR, shown on the opt-out card. It only
// blames the Drive API setup when the error actually says so — other
// failures reach Google fine, so claiming the API is not enabled would
// send the user down the wrong path.
function ocrErrorAdvice_(error) {
  const err = String(error || '');
  if (/has not been used in project|is disabled|has not been enabled/i.test(err)) {
    return ' The scan itself is probably fine — this usually means the Drive API is not enabled under Services in the Apps Script editor, or the project was not re-authorized after the drive.file scope was added. Enable it, re-authorize, and tap Opt out again.';
  }
  if (/not sufficient|insufficient|PERMISSION_DENIED|access denied/i.test(err)) {
    return ' This looks like a stale authorization: run any function in the Apps Script editor and approve the prompt again, then tap Opt out again.';
  }
  return '';
}

// Adds a short note to an opt-out card when the scan OCR failed, so a
// broken Drive setup does not fail silently. No note when OCR was not
// attempted or succeeded.
function addOcrErrorNote_(cardBuilder, params) {
  if (!params || !params.ocrError) return;
  cardBuilder.addSection(
    CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        '<font color="#D93025"><b>Couldn\'t read the return address off the scan:</b></font> ' +
        escapeHtml_(params.ocrError) + escapeHtml_(ocrErrorAdvice_(params.ocrError))
      )
    )
  );
}

function handleOptOutClick(e) {
  const params = (e && e.parameters) || {};
  const profile = getUserProfile_();

  const nextParams = {
    senderName: String(params.senderName || ''),
    hasExplicitSender: String(params.hasExplicitSender || 'false'),
    senderFromOcr: String(params.senderFromOcr || 'false'),
    returnAddress: String(params.returnAddress || ''),
    isJunk: String(params.isJunk || 'false'),
    isCurrentResident: String(params.isCurrentResident || 'false'),
    mailClass: String(params.mailClass || ''),
    isRealScan: String(params.isRealScan || 'false'),
    messageId: String(params.messageId || ''),
    scanFilename: String(params.scanFilename || ''),
    ocrError: ''
  };

  // One tap does it all: for a real envelope scan with no return address
  // yet — or with no sender name yet — read the scan first (Drive OCR,
  // cached for 6 hours), then open the opt-out card with it already
  // filled in. A failed OCR just means the card opens without the
  // address, as before — the failure is noted on the card so a broken
  // Drive setup does not fail silently. OCR is skipped only when the
  // digest already gave both the address and the sender name: the
  // address may be known while the name is not, and the name is printed
  // on the envelope too.
  if (nextParams.isRealScan === 'true' &&
      (!nextParams.returnAddress || nextParams.hasExplicitSender !== 'true') &&
      nextParams.messageId && nextParams.scanFilename) {
    const accessToken = getGmailAccessToken_(e);
    if (accessToken) {
      GmailApp.setCurrentMessageAccessToken(accessToken);
    }
    try {
      const ocr = ocrScanByFilename_(nextParams.messageId, nextParams.scanFilename,
        nextParams.hasExplicitSender !== 'true');
      if (ocr.text) {
        if (ocr.returnAddress) nextParams.returnAddress = ocr.returnAddress;
        if (ocr.isJunk) {
          nextParams.isJunk = 'true';
          nextParams.isCurrentResident = ocr.isCurrentResident ? 'true' : 'false';
        }
        // The class lands with the same read, even when the piece is
        // not junk: a First-Class piece has a class but no junk flag.
        if (ocr.mailClass) nextParams.mailClass = ocr.mailClass;
        // An OCR-confirmed sender replaces the placeholder name only:
        // a sender the digest already named is kept as-is.
        if (nextParams.hasExplicitSender !== 'true' && ocr.matchedSender) {
          nextParams.senderName = ocr.matchedSender;
          nextParams.hasExplicitSender = 'true';
          nextParams.senderFromOcr = 'true';
        }
      } else if (ocr.error) {
        nextParams.ocrError = ocr.error;
      }
    } catch (err) {
      // No message attached (editor run), no such attachment, or a Drive
      // failure: open the opt-out card anyway, without the OCR address.
      const message = (err && err.message) ? String(err.message) : String(err);
      Logger.log('Opt-out OCR skipped: ' + message);
      nextParams.ocrError = message;
    }
  }

  const nextCard = (!profile.name || !profile.address)
    ? buildAddressFormCard_(nextParams)
    : buildSenderOptOutCard_(nextParams);

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(nextCard))
    .build();
}

function handleSaveAddressAndContinue(e) {
  const formInput = (e && e.formInput) || {};
  const params = (e && e.parameters) || {};
  const saved = readProfileFormInput_(formInput);

  if (!saved.complete) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Please enter your first and last name, street address, city, state, and ZIP code.')
      )
      .build();
  }

  saveUserProfile_(saved.name, saved.address);
  const optOutCard = buildSenderOptOutCard_(params);

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(optOutCard))
    .setNotification(CardService.newNotification().setText('Saved your name & mailing address.'))
    .build();
}

function handleOpenEditProfile(e) {
  const params = (e && e.parameters) || {};
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildAddressFormCard_(params)))
    .build();
}

function handleSaveProfileOnly(e) {
  const formInput = (e && e.formInput) || {};
  const params = (e && e.parameters) || {};
  const saved = readProfileFormInput_(formInput);

  if (!saved.complete) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Please enter your first and last name, street address, city, state, and ZIP code.')
      )
      .build();
  }

  saveUserProfile_(saved.name, saved.address);
  const refreshedRoot = rebuildRootCardFromContext_(e, params.messageId);

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().popToRoot().updateCard(refreshedRoot))
    .setNotification(CardService.newNotification().setText('Saved mailing info.'))
    .build();
}

function handleCreateOptOutDraft(e) {
  const accessToken = getGmailAccessToken_(e);
  if (!accessToken) {
    // No access token: this happens when the function is run directly from
    // the editor's function dropdown, where there is no event object.
    // GmailApp.createDraft would fail with the cryptic
    // "Access denied: Missing access token for authorization. Request:
    // MailboxService.CreateDraft" — so don't even try. A compose action
    // must return a draft and has no card to show, so just log a plain
    // note and return without an error; the editor run then completes
    // cleanly instead of showing a red error.
    Logger.log('No Gmail access token. Open a digest email in Gmail and tap the opt-out button there — running this function directly from the editor has no message or authorization to create a draft with.');
    return null;
  }
  GmailApp.setCurrentMessageAccessToken(accessToken);

  const params = (e && e.parameters) || {};
  const formInput = (e && e.formInput) || {};

  const recipient = String(formInput.customRecipientEmail || params.recipient || '').trim();
  const senderName = params.senderName || 'Marketing Department';
  const userName = params.userName || getUserProfile_().name || '';
  const userAddress = params.userAddress || getUserProfile_().address || '';

  const subject = 'Request to Remove Name and Address from Direct Mail List';
  const body = buildOptOutEmailBody_(senderName, userName, userAddress);

  const draft = GmailApp.createDraft(recipient, subject, body);
  return CardService.newComposeActionResponseBuilder()
    .setGmailDraft(draft)
    .build();
}




/* ==========================================================================
 * TEMPLATES & STORAGE HELPERS
 * ========================================================================== */

/**
 * Splits a stored full name into first / middle / last parts for the
 * profile form: "Alex Taylor Morgan" -> first Alex, middle
 * Taylor, last Morgan; "Alex Morgan" -> first Alex, last Morgan, no
 * middle; a single word is the first name.
 *
 * @param {string} name
 * @return {{first: string, middle: string, last: string}}
 */
function splitPersonName_(name) {
  const words = normalizeWhitespace_(name || '').split(/\s+/).filter(Boolean);
  if (!words.length) return { first: '', middle: '', last: '' };
  if (words.length === 1) return { first: words[0], middle: '', last: '' };
  return {
    first: words[0],
    middle: words.slice(1, -1).join(' '),
    last: words[words.length - 1]
  };
}

/**
 * Joins the profile form's name parts back into the single stored
 * name: first + middle (when there is one) + last.
 */
function joinPersonName_(first, middle, last) {
  return [first, middle, last]
    .map(function (s) { return normalizeWhitespace_(s || ''); })
    .filter(Boolean)
    .join(' ');
}

/**
 * Splits a stored mailing address into its parts for the profile
 * form: street, apartment, city, state, ZIP. The apartment is the
 * "APT B3" tail of the street part (or its own comma part, "123 Main
 * St, APT 4, ..."), when there is one; the state and ZIP may be one
 * part ("IL 62701") or two ("IL", "62701"). Parts that are
 * missing come back as '' — the form leaves them blank rather than
 * guessing.
 *
 * @param {string} address
 * @return {{street: string, apartment: string, city: string, state: string, zip: string}}
 */
function splitMailingAddress_(address) {
  const out = { street: '', apartment: '', city: '', state: '', zip: '' };
  const raw = String(address || '').trim();
  if (!raw) return out;
  // Newlines and commas both separate parts: "123 Main St APT 4
  // Springfield, IL 62701" on two lines is the same three parts as
  // the comma form.
  let parts = raw.split(/[\r\n,]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!parts.length) return out;
  // Street part first, with the secondary unit tail split off it —
  // the whole tail ("APT B3", "STE 200", "# 4"), designator and
  // number together, since the box holds the designator now.
  const streetPart = parts[0];
  const aptMatch = streetPart.match(new RegExp('^(.*?)\\s+((?:' + USPS_SECONDARY_DESIGNATOR_PATTERN_ + '|#)\\.?\\s*[A-Za-z0-9-]*)\\s*$', 'i'));
  if (aptMatch) {
    // The tail is not a unit when its value is a street suffix
    // ("123 Apartment Rd" is a street named Apartment, not a unit).
    const tailValue = aptMatch[2].replace(/^(?:[A-Za-z]+|#)\.?\s*/, '').toUpperCase();
    if (!USPS_STREET_SUFFIXES_[tailValue]) {
      out.street = aptMatch[1].trim();
      out.apartment = aptMatch[2].trim();
    } else {
      out.street = streetPart;
    }
  } else {
    out.street = streetPart;
  }
  let rest = parts.slice(1);
  // A secondary unit as its own comma part ("123 Main St, APT 4, ...").
  if (rest.length) {
    const aptPart = rest[0].match(new RegExp('^(?:' + USPS_SECONDARY_DESIGNATOR_PATTERN_ + '|#)\\.?\\s*[A-Za-z0-9-]*$', 'i'));
    if (aptPart && !out.apartment) {
      out.apartment = rest[0].trim();
      rest = rest.slice(1);
    }
  }
  if (!rest.length) return out;
  // Last part holds the ZIP (with the state, or on its own).
  const last = rest[rest.length - 1];
  const zipMatch = last.match(/^(?:([A-Za-z]{2})\s+)?(\d{5}(?:-\d{4})?)$/);
  if (zipMatch) {
    out.zip = zipMatch[2];
    if (zipMatch[1]) out.state = zipMatch[1].toUpperCase();
    const cityParts = rest.slice(0, -1);
    if (cityParts.length && /^[A-Za-z]{2}$/.test(cityParts[cityParts.length - 1]) && !out.state) {
      out.state = cityParts.pop().toUpperCase();
    }
    out.city = cityParts.join(', ');
  } else {
    out.city = rest.join(', ');
  }
  return out;
}

/**
 * Joins the profile form's address parts back into the single stored
 * address: "123 Main St APT 4, Springfield, IL 62701". The
 * secondary unit keeps its designator, standardized (C2: "Apartment
 * B3" -> "APT B3", "Ste 200" -> "STE 200"); a bare number is an
 * apartment and becomes "APT B3".
 */
function joinMailingAddress_(street, apartment, city, state, zip) {
  const cleanStreet = normalizeWhitespace_(street || '');
  const unit = standardizeSecondaryUnit_(apartment);
  const streetPart = unit ? cleanStreet + ' ' + unit : cleanStreet;
  const cityPart = normalizeWhitespace_(city || '');
  const stateZip = [normalizeWhitespace_(state || '').toUpperCase(), normalizeWhitespace_(zip || '')].filter(Boolean).join(' ');
  return [streetPart, cityPart, stateZip].filter(Boolean).join(', ');
}

/**
 * Reads the profile form's fields (first / middle / last name and
 * street / apartment / city / state / ZIP) back into the single
 * stored name and address strings. First name, last name, street,
 * city, state, and ZIP are required; middle name and apartment are
 * optional. Older submissions with the single "Full Name" and
 * "Mailing Address" fields still work.
 *
 * @param {Object} formInput
 * @return {{name: string, address: string, complete: boolean}}
 */
function readProfileFormInput_(formInput) {
  const input = formInput || {};
  if ('firstName' in input || 'streetAddress' in input) {
    const first = normalizeWhitespace_(input.firstName || '');
    const middle = normalizeWhitespace_(input.middleName || '');
    const last = normalizeWhitespace_(input.lastName || '');
    const street = normalizeWhitespace_(input.streetAddress || '');
    const apartment = normalizeWhitespace_(input.apartment || '');
    const city = normalizeWhitespace_(input.city || '');
    const state = normalizeWhitespace_(input.state || '');
    const zip = normalizeWhitespace_(input.zipCode || '');
    return {
      name: joinPersonName_(first, middle, last),
      address: joinMailingAddress_(street, apartment, city, state, zip),
      complete: Boolean(first && last && street && city && state && zip)
    };
  }
  const name = normalizeWhitespace_(input.userName || '');
  const address = String(input.userAddress || '').trim();
  return { name: name, address: address, complete: Boolean(name && address) };
}

// USPS Publication 28, Appendix C1: standard street suffix
// abbreviations (pe.usps.com/text/pub28/28apc_002.htm). Keys are the
// primary suffix and its commonly used forms; values are the Postal
// Service standard abbreviation. Only the LAST word of a street is
// ever a suffix — "Cedar" in "Cedar Creek Rd" is the street's
// name and stays "CEDAR", while "Rd" becomes "RD".
var USPS_STREET_SUFFIXES_ = {
  ALLEE: 'ALY', ALLEY: 'ALY', ALLY: 'ALY', ALY: 'ALY',
  ANEX: 'ANX', ANNEX: 'ANX', ANNX: 'ANX', ANX: 'ANX',
  ARC: 'ARC', ARCADE: 'ARC',
  AV: 'AVE', AVE: 'AVE', AVEN: 'AVE', AVENU: 'AVE', AVENUE: 'AVE', AVN: 'AVE', AVNUE: 'AVE',
  BAYOO: 'BYU', BAYOU: 'BYU',
  BCH: 'BCH', BEACH: 'BCH',
  BEND: 'BND', BND: 'BND',
  BLF: 'BLF', BLUF: 'BLF', BLUFF: 'BLF',
  BLUFFS: 'BLFS',
  BOT: 'BTM', BTM: 'BTM', BOTTM: 'BTM', BOTTOM: 'BTM',
  BLVD: 'BLVD', BOUL: 'BLVD', BOULEVARD: 'BLVD', BOULV: 'BLVD',
  BR: 'BR', BRNCH: 'BR', BRANCH: 'BR',
  BRDGE: 'BRG', BRG: 'BRG', BRIDGE: 'BRG',
  BRK: 'BRK', BROOK: 'BRK',
  BROOKS: 'BRKS',
  BURG: 'BG',
  BURGS: 'BGS',
  BYP: 'BYP', BYPA: 'BYP', BYPAS: 'BYP', BYPASS: 'BYP', BYPS: 'BYP',
  CAMP: 'CP', CP: 'CP', CMP: 'CP',
  CANYN: 'CYN', CANYON: 'CYN', CNYN: 'CYN',
  CAPE: 'CPE', CPE: 'CPE',
  CAUSEWAY: 'CSWY', CAUSWA: 'CSWY', CSWY: 'CSWY',
  CEN: 'CTR', CENT: 'CTR', CENTER: 'CTR', CENTR: 'CTR', CENTRE: 'CTR', CNTER: 'CTR', CNTR: 'CTR', CTR: 'CTR',
  CENTERS: 'CTRS',
  CIR: 'CIR', CIRC: 'CIR', CIRCL: 'CIR', CIRCLE: 'CIR', CRCL: 'CIR', CRCLE: 'CIR',
  CIRCLES: 'CIRS',
  CLF: 'CLF', CLIFF: 'CLF',
  CLFS: 'CLFS', CLIFFS: 'CLFS',
  CLB: 'CLB', CLUB: 'CLB',
  COMMON: 'CMN',
  COMMONS: 'CMNS',
  COR: 'COR', CORNER: 'COR',
  CORNERS: 'CORS', CORS: 'CORS',
  COURSE: 'CRSE', CRSE: 'CRSE',
  COURT: 'CT', CT: 'CT',
  COURTS: 'CTS', CTS: 'CTS',
  COVE: 'CV', CV: 'CV',
  COVES: 'CVS', CVS: 'CVS',
  CREEK: 'CRK', CRK: 'CRK',
  CRESCENT: 'CRES', CRES: 'CRES', CRSENT: 'CRES', CRSNT: 'CRES',
  CREST: 'CRST',
  CROSSING: 'XING', CRSSNG: 'XING', XING: 'XING',
  CROSSROAD: 'XRD',
  CROSSROADS: 'XRDS',
  CURVE: 'CURV',
  DALE: 'DL', DL: 'DL',
  DAM: 'DM', DM: 'DM',
  DIV: 'DV', DIVIDE: 'DV', DV: 'DV', DVD: 'DV',
  DR: 'DR', DRIV: 'DR', DRIVE: 'DR', DRV: 'DR',
  DRIVES: 'DRS',
  EST: 'EST', ESTATE: 'EST',
  ESTATES: 'ESTS', ESTS: 'ESTS',
  EXP: 'EXPY', EXPR: 'EXPY', EXPRESS: 'EXPY', EXPRESSWAY: 'EXPY', EXPW: 'EXPY', EXPY: 'EXPY',
  EXT: 'EXT', EXTENSION: 'EXT', EXTN: 'EXT', EXTNSN: 'EXT',
  EXTS: 'EXTS',
  FALL: 'FALL',
  FALLS: 'FLS', FLS: 'FLS',
  FERRY: 'FRY', FRRY: 'FRY', FRY: 'FRY',
  FIELD: 'FLD', FLD: 'FLD',
  FIELDS: 'FLDS', FLDS: 'FLDS',
  FLAT: 'FLT', FLT: 'FLT',
  FLATS: 'FLTS', FLTS: 'FLTS',
  FORD: 'FRD', FRD: 'FRD',
  FORDS: 'FRDS',
  FOREST: 'FRST', FRST: 'FRST',
  FORGES: 'FRGS',
  FORG: 'FRG', FORGE: 'FRG', FRG: 'FRG',
  FORK: 'FRK', FRK: 'FRK',
  FORKS: 'FRKS', FRKS: 'FRKS',
  FORT: 'FT', FRT: 'FT', FT: 'FT',
  FREEWAY: 'FWY', FREEWY: 'FWY', FRWAY: 'FWY', FRWY: 'FWY', FWY: 'FWY',
  GARDEN: 'GDN', GARDN: 'GDN', GRDEN: 'GDN', GRDN: 'GDN',
  GARDENS: 'GDNS', GDNS: 'GDNS', GRDNS: 'GDNS',
  GATEWAY: 'GTWY', GATEWY: 'GTWY', GATWAY: 'GTWY', GTWAY: 'GTWY', GTWY: 'GTWY',
  GLEN: 'GLN', GLN: 'GLN',
  GLENS: 'GLNS',
  GREEN: 'GRN', GRN: 'GRN',
  GREENS: 'GRNS',
  GROV: 'GRV', GROVE: 'GRV', GRV: 'GRV',
  GROVES: 'GRVS',
  HARB: 'HBR', HARBOR: 'HBR', HARBR: 'HBR', HBR: 'HBR', HRBOR: 'HBR',
  HARBORS: 'HBRS',
  HAVEN: 'HVN', HVN: 'HVN',
  HT: 'HTS', HEIGHTS: 'HTS', HTS: 'HTS',
  HIGHWAY: 'HWY', HIGHWY: 'HWY', HIWAY: 'HWY', HIWY: 'HWY', HWAY: 'HWY', HWY: 'HWY',
  HILL: 'HL', HL: 'HL',
  HILLS: 'HLS', HLS: 'HLS',
  HLLW: 'HOLW', HOLLOW: 'HOLW', HOLW: 'HOLW',
  HOLLOWS: 'HOLWS', HOLWS: 'HOLWS',
  INLT: 'INLT',
  IS: 'IS', ISLAND: 'IS', ISLND: 'IS',
  ISLANDS: 'ISS', ISLNDS: 'ISS', ISS: 'ISS',
  ISLE: 'ISLE',
  JCT: 'JCT', JCTION: 'JCT', JCTN: 'JCT', JUNCTION: 'JCT', JUNCTN: 'JCT', JUNCTON: 'JCT',
  JCTNS: 'JCTS', JCTS: 'JCTS', JUNCTIONS: 'JCTS',
  KEY: 'KY', KY: 'KY',
  KEYS: 'KYS', KYS: 'KYS',
  KNL: 'KNL', KNOL: 'KNL', KNOLL: 'KNL',
  KNLS: 'KNLS', KNOLLS: 'KNLS',
  LK: 'LK', LAKE: 'LK',
  LKS: 'LKS', LAKES: 'LKS',
  LAND: 'LAND',
  LANDING: 'LNDG', LNDG: 'LNDG', LNDNG: 'LNDG',
  LANE: 'LN', LN: 'LN',
  LGT: 'LGT', LIGHT: 'LGT',
  LIGHTS: 'LGTS',
  LF: 'LF', LOAF: 'LF',
  LCK: 'LCK', LOCK: 'LCK',
  LCKS: 'LCKS', LOCKS: 'LCKS',
  LDG: 'LDG', LDGE: 'LDG', LODG: 'LDG', LODGE: 'LDG',
  LOOP: 'LOOP',
  MALL: 'MALL',
  MNR: 'MNR', MANOR: 'MNR',
  MANORS: 'MNRS', MNRS: 'MNRS',
  MEADOW: 'MDW', MDW: 'MDW',
  MEADOWS: 'MDWS', MDWS: 'MDWS', MEDOWS: 'MDWS',
  MEWS: 'MEWS',
  MILL: 'ML',
  MILLS: 'MLS',
  MISSN: 'MSN', MSSN: 'MSN',
  MOTORWAY: 'MTWY',
  MNT: 'MT', MT: 'MT', MOUNT: 'MT',
  MNTAIN: 'MTN', MNTN: 'MTN', MOUNTAIN: 'MTN', MOUNTIN: 'MTN', MTIN: 'MTN', MTN: 'MTN',
  MNTNS: 'MTNS', MOUNTAINS: 'MTNS',
  NCK: 'NCK', NECK: 'NCK',
  ORCH: 'ORCH', ORCHARD: 'ORCH', ORCHRD: 'ORCH',
  OVAL: 'OVAL', OVL: 'OVAL',
  OVERPASS: 'OPAS',
  PARK: 'PARK', PRK: 'PARK',
  PARKS: 'PARK',
  PARKWAY: 'PKWY', PARKWY: 'PKWY', PKWAY: 'PKWY', PKWY: 'PKWY', PKY: 'PKWY',
  PARKWAYS: 'PKWY', PKWYS: 'PKWY',
  PASS: 'PASS',
  PASSAGE: 'PSGE',
  PATH: 'PATH',
  PIKE: 'PIKE',
  PINE: 'PNE',
  PINES: 'PNES', PNES: 'PNES',
  PL: 'PL',
  PLAIN: 'PLN', PLN: 'PLN',
  PLAINS: 'PLNS', PLNS: 'PLNS',
  PLAZA: 'PLZ', PLZ: 'PLZ', PLZA: 'PLZ',
  POINT: 'PT', PT: 'PT',
  POINTS: 'PTS', PTS: 'PTS',
  PORT: 'PRT', PRT: 'PRT',
  PORTS: 'PRTS', PRTS: 'PRTS',
  PR: 'PR', PRAIRIE: 'PR', PRR: 'PR',
  RAD: 'RADL', RADIAL: 'RADL', RADIEL: 'RADL', RADL: 'RADL',
  RAMP: 'RAMP',
  RANCH: 'RNCH', RNCH: 'RNCH',
  RANCHES: 'RNCHS', RNCHS: 'RNCHS',
  RAPID: 'RPD', RPD: 'RPD',
  RAPIDS: 'RPDS', RPDS: 'RPDS',
  REST: 'RST', RST: 'RST',
  RDG: 'RDG', RDGE: 'RDG', RIDGE: 'RDG',
  RDGS: 'RDGS', RIDGES: 'RDGS',
  RIV: 'RIV', RIVER: 'RIV', RVR: 'RIV', RIVR: 'RIV',
  RD: 'RD', ROAD: 'RD',
  ROADS: 'RDS', RDS: 'RDS',
  ROUTE: 'RTE',
  ROW: 'ROW',
  RUE: 'RUE',
  RUN: 'RUN',
  SHL: 'SHL', SHOAL: 'SHL',
  SHLS: 'SHLS', SHOALS: 'SHLS',
  SHOAR: 'SHR', SHORE: 'SHR', SHR: 'SHR',
  SHOARS: 'SHRS', SHORES: 'SHRS', SHRS: 'SHRS',
  SKYWAY: 'SKWY',
  SPG: 'SPG', SPNG: 'SPG', SPRING: 'SPG', SPRNG: 'SPG',
  SPGS: 'SPGS', SPNGS: 'SPGS', SPRINGS: 'SPGS', SPRNGS: 'SPGS',
  SPUR: 'SPUR',
  SPURS: 'SPUR',
  SQ: 'SQ', SQR: 'SQ', SQRE: 'SQ', SQU: 'SQ', SQUARE: 'SQ',
  SQRS: 'SQS', SQUARES: 'SQS',
  STA: 'STA', STATION: 'STA', STATN: 'STA', STN: 'STA',
  STRA: 'STRA', STRAV: 'STRA', STRAVEN: 'STRA', STRAVENUE: 'STRA', STRVN: 'STRA', STRVNUE: 'STRA',
  STREAM: 'STRM', STREME: 'STRM', STRM: 'STRM',
  STREET: 'ST', STRT: 'ST', ST: 'ST', STR: 'ST',
  STREETS: 'STS',
  SMT: 'SMT', SUMIT: 'SMT', SUMITT: 'SMT', SUMMIT: 'SMT',
  TER: 'TER', TERR: 'TER', TERRACE: 'TER',
  THROUGHWAY: 'TRWY',
  TRACE: 'TRCE', TRCE: 'TRCE',
  TRACK: 'TRAK', TRAK: 'TRAK',
  TRACKS: 'TRKS', TRKS: 'TRKS',
  TRAFFICWAY: 'TRFY',
  TRAIL: 'TRL', TRL: 'TRL',
  TRAILS: 'TRLS', TRLS: 'TRLS',
  TRAILER: 'TRLR', TRLR: 'TRLR',
  TUNEL: 'TUNL', TUNL: 'TUNL', TUNLS: 'TUNL', TUNNEL: 'TUNL', TUNNELS: 'TUNL', TUNNL: 'TUNL',
  TRNPK: 'TPKE', TURNPIKE: 'TPKE', TURNPK: 'TPKE',
  UNDERPASS: 'UPAS',
  UN: 'UN', UNION: 'UN',
  UNIONS: 'UNS',
  VALLEY: 'VLY', VALLY: 'VLY', VLLY: 'VLY', VLY: 'VLY',
  VALLEYS: 'VLYS', VLYS: 'VLYS',
  VDCT: 'VIA', VIA: 'VIA', VIADCT: 'VIA', VIADUCT: 'VIA',
  VIEW: 'VW', VW: 'VW',
  VIEWS: 'VWS', VWS: 'VWS',
  VILL: 'VLG', VILLAG: 'VLG', VILLAGE: 'VLG', VILLG: 'VLG', VILLIAGE: 'VLG', VLG: 'VLG',
  VILLAGES: 'VLGS', VLGS: 'VLGS',
  VILLE: 'VL', VL: 'VL',
  VIS: 'VIS', VIST: 'VIS', VISTA: 'VIS', VST: 'VIS', VSTA: 'VIS',
  WALK: 'WALK',
  WALKS: 'WALK',
  WALL: 'WALL',
  WAY: 'WAY', WY: 'WAY',
  WAYS: 'WAYS',
  WELL: 'WL',
  WELLS: 'WLS', WLS: 'WLS'
};

// USPS Publication 28, Appendix C2: approved secondary unit
// designators (pe.usps.com/text/pub28/pub28apc_003.htm). Keys are
// the full word and its approved abbreviation; values are the
// abbreviation to print. Designators marked ** in Appendix C2
// (FRNT, LBBY, LOWR, OFC, PH, REAR, SIDE, UPPR) need no secondary
// range after them.
var USPS_SECONDARY_UNIT_DESIGNATORS_ = {
  APARTMENT: 'APT', APT: 'APT',
  BASEMENT: 'BSMT', BSMT: 'BSMT',
  BUILDING: 'BLDG', BLDG: 'BLDG',
  DEPARTMENT: 'DEPT', DEPT: 'DEPT',
  FLOOR: 'FL', FL: 'FL',
  FRONT: 'FRNT', FRNT: 'FRNT',
  HANGER: 'HNGR', HNGR: 'HNGR',
  KEY: 'KEY',
  LOBBY: 'LBBY', LBBY: 'LBBY',
  LOT: 'LOT',
  LOWER: 'LOWR', LOWR: 'LOWR',
  OFFICE: 'OFC', OFC: 'OFC',
  PENTHOUSE: 'PH', PH: 'PH',
  PIER: 'PIER',
  REAR: 'REAR',
  ROOM: 'RM', RM: 'RM',
  SIDE: 'SIDE',
  SLIP: 'SLIP',
  SPACE: 'SPC', SPC: 'SPC',
  STOP: 'STOP',
  SUITE: 'STE', STE: 'STE',
  TRAILER: 'TRLR', TRLR: 'TRLR',
  UNIT: 'UNIT',
  UPPER: 'UPPR', UPPR: 'UPPR'
};

// The designator words, longest first, for matching a secondary
// unit at the end of a street part ("APARTMENT" before "APT", so
// the long form is never read as the short one plus a stray word).
var USPS_SECONDARY_DESIGNATOR_PATTERN_ = Object.keys(USPS_SECONDARY_UNIT_DESIGNATORS_)
  .sort(function (a, b) { return b.length - a.length; }).join('|');

/**
 * Reads a secondary unit value from the profile form's box: "APT
 * B3", "Apartment B3", "STE 200", "FRNT" (no range needed), or "#
 * 4" — the pound sign is replaced by APT, per 213: # should not be
 * used when the correct designation is known. Returns the designator
 * abbreviation and the number after it, or null when the value has
 * no designator in it.
 *
 * @param {string} value
 * @return {{designator: string, number: string}|null}
 */
function parseSecondaryUnit_(value) {
  var clean = normalizeWhitespace_(value || '');
  if (!clean) return null;
  var pound = clean.match(/^#\s*(.+)$/);
  if (pound) return { designator: 'APT', number: pound[1].trim() };
  var two = clean.match(/^([A-Za-z]+)\.?\s+(.+)$/);
  if (two) {
    var abbrev = USPS_SECONDARY_UNIT_DESIGNATORS_[two[1].toUpperCase()];
    if (abbrev) return { designator: abbrev, number: two[2].trim() };
    return null;
  }
  var one = USPS_SECONDARY_UNIT_DESIGNATORS_[clean.toUpperCase()];
  if (one) return { designator: one, number: '' };
  return null;
}

/**
 * Standardizes a secondary unit value the Publication 28 way:
 * "Apartment B3" -> "APT B3", "Ste 200" -> "STE 200", "FRNT" ->
 * "FRNT". A bare number with no designator ("B3") is an apartment
 * and becomes "APT B3" — the box is the secondary unit, so a number
 * on its own is one. Anything else comes back as typed.
 *
 * @param {string} value
 * @return {string}
 */
function standardizeSecondaryUnit_(value) {
  var clean = normalizeWhitespace_(value || '');
  if (!clean) return '';
  var parsed = parseSecondaryUnit_(clean);
  if (parsed) {
    return parsed.number
      ? parsed.designator + ' ' + parsed.number.toUpperCase()
      : parsed.designator;
  }
  if (/^[A-Za-z0-9-]+$/.test(clean)) return 'APT ' + clean.toUpperCase();
  return clean;
}

/**
 * Standardizes a street line the Publication 28 way (212: uppercase
 * letters are preferred on all lines of the address block; C1: the
 * suffix in its standard abbreviation). Only the last word is a
 * suffix, and periods come off ("P.O. Box 600" -> "PO BOX 600").
 *
 * @param {string} street
 * @return {string}
 */
function standardizeStreetLine_(street) {
  var words = normalizeWhitespace_(street || '').split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  var last = words[words.length - 1].toUpperCase().replace(/[^A-Z]/g, '');
  var abbrev = USPS_STREET_SUFFIXES_[last];
  if (abbrev) words[words.length - 1] = abbrev;
  return words.join(' ').toUpperCase().replace(/\./g, '');
}

/**
 * Formats the saved name and mailing address the USPS Publication
 * 28 way (212: uppercase letters preferred on all lines of the
 * address block; C1: street suffix in its standard abbreviation;
 * C2: secondary unit designator in its standard abbreviation;
 * 213: the unit goes at the end of the Delivery Address Line, and
 * 213.3: when it cannot fit there, on the line immediately above
 * it). The delivery line holds 30 characters — Publication 28
 * states no number for "cannot fit", so 30 is the add-on's own
 * line-fit rule, not a USPS figure. The result is the address
 * block: name / delivery address (with the unit) / city, state
 * ZIP, with the unit on its own line above the street when the
 * delivery line would run long. An address with no separators is
 * left on one delivery line rather than guessed apart.
 *
 * @param {string} name
 * @param {string} address
 * @return {string}
 */
function formatMailingAddress_(name, address) {
  const parts = splitMailingAddress_(address);
  const lines = [normalizeWhitespace_(name || '').toUpperCase()];
  const streetLine = standardizeStreetLine_(parts.street);
  const unit = standardizeSecondaryUnit_(parts.apartment);
  const cityLine = [parts.city, parts.state, parts.zip]
    .map(function (s) { return normalizeWhitespace_(s || ''); })
    .filter(Boolean)
    .join(' ')
    .toUpperCase();
  const deliveryLine = unit ? streetLine + ' ' + unit : streetLine;
  if (streetLine) {
    // 213.3: when the delivery line cannot hold the street and the
    // unit together, the unit goes on the line immediately above it.
    if (unit && deliveryLine.length > 30) {
      lines.push(unit);
      lines.push(streetLine);
    } else {
      lines.push(deliveryLine);
    }
  } else if (unit) {
    lines.push(unit);
  }
  if (cityLine) lines.push(cityLine);
  return lines.join('\n');
}

function buildOptOutEmailBody_(senderName, userName, userAddress) {
  // Belt and braces: the opt-out card asks for a real company name before
  // reaching this point, but no draft should ever greet a placeholder.
  const clean = String(senderName || '').trim();
  const greetingName = (!clean || /^Envelope Scan #/i.test(clean) || clean === 'Advertiser Campaign')
    ? 'Marketing Department'
    : clean;
  return [
    'Hello ' + greetingName + ' Privacy / Customer Care Team,',
    '',
    'Please remove my name and mailing address from all promotional and marketing direct mail lists, including any prospect, catalog, or third-party rented/shared lists.',
    '',
    'Name and address to suppress:',
    formatMailingAddress_(userName, userAddress),
    '',
    'I understand it may take several weeks for mailings already in production to stop. Please confirm receipt of this opt-out request.',
    '',
    'Thank you,',
    userName
  ].join('\n');
}

function getUserProfile_() {
  const props = PropertiesService.getUserProperties();
  return {
    name: props.getProperty(PROP_KEYS.USER_NAME) || '',
    address: props.getProperty(PROP_KEYS.USER_ADDRESS) || ''
  };
}

function saveUserProfile_(name, address) {
  const props = PropertiesService.getUserProperties();
  props.setProperties({
    [PROP_KEYS.USER_NAME]: name,
    [PROP_KEYS.USER_ADDRESS]: address
  });
}

function rebuildRootCardFromContext_(e, paramMessageId) {
  const accessToken = getGmailAccessToken_(e);
  if (accessToken) {
    GmailApp.setCurrentMessageAccessToken(accessToken);
  }
  const messageId =
    paramMessageId ||
    (e && e.gmail && e.gmail.messageId) ||
    (e && e.messageMetadata && e.messageMetadata.messageId);

  if (!messageId) {
    return onHomepage(e);
  }

  const message = GmailApp.getMessageById(messageId);
  const from = message.getFrom() || '';
  const subject = message.getSubject() || '';
  if (!isInformedDeliveryDigest_(from, subject)) {
    return buildNonDigestCard_();
  }
  const digestData = parseDigestMessage_(message);
  return buildDigestCard_(digestData, {
    messageId: messageId,
    subject: subject,
    from: from
  });
}

function getGmailAccessToken_(e) {
  return (e && e.gmail && e.gmail.accessToken) ||
         (e && e.messageMetadata && e.messageMetadata.accessToken) ||
         '';
}

/* ==========================================================================
 * LOW-LEVEL HTML & STRING HELPERS
 * ========================================================================== */

function extractSpanTextByIdPrefix_(html, idPrefix) {
  const re = new RegExp('<span\\b[^>]*id=["\']' + escapeRegex_(idPrefix) + '[^"\']*["\'][^>]*>([\\s\\S]*?)<\\/span>', 'i');
  const m = html.match(re);
  return m ? normalizeWhitespace_(decodeHtmlEntities_(stripHtmlTags_(m[1]))) : '';
}

function extractAllSpanMatchesByIdPrefix_(html, idPrefix) {
  const re = new RegExp('<span\\b[^>]*id=["\']' + escapeRegex_(idPrefix) + '[^"\']*["\'][^>]*>([\\s\\S]*?)<\\/span>', 'gi');
  const results = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    results.push({
      index: m.index,
      text: normalizeWhitespace_(decodeHtmlEntities_(stripHtmlTags_(m[1])))
    });
  }
  return results;
}

function extractHtmlAttr_(attrString, attrName) {
  const re = new RegExp('\\b' + escapeRegex_(attrName) + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
  const m = String(attrString || '').match(re);
  return m ? (m[1] || m[2] || m[3] || '') : '';
}

function stripHtmlTags_(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ');
}

function decodeHtmlEntities_(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, function (_, dec) {
      return String.fromCharCode(parseInt(dec, 10));
    });
}

function normalizeWhitespace_(str) {
  return String(str || '').replace(/\s+/g, ' ').trim();
}

function normalizeSenderKey_(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function lookupCacheKey_(senderName, returnAddress) {
  const nameKey = normalizeSenderKey_(senderName);
  if (!nameKey) return '';
  const addrNorm = String(returnAddress || '')
    .replace(/\bP\.?\s*O\.?\s+BOX\b/gi, 'po box')
    .replace(/(\b\d{5})-\d{4}\b/g, '$1');
  const addrKey = normalizeSenderKey_(addrNorm).slice(0, 80);
  return addrKey ? (nameKey + '|' + addrKey) : nameKey;
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegex_(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Built-in realistic USPS Informed Delivery digest HTML fixture for the parser test helpers (testParseDigestHtml / runSampleDigestTest).
 */
function getSampleDigestHtml_() {
  return [
    '<html><body>',
    '<p>You have <span id="total-mailpieces">4</span> mailpiece(s) and <span id="total-packages">1</span> inbound package(s) arriving soon.</p>',
    '<table class="mailpiece">',
    '  <tr><td>',
    '    <p>FROM: <span id="campaign-from-span-id">AARP</span></p>',
    '    <img src="cid:mailer-901234.jpg" alt="AARP Offer">',
    '    <img src="cid:content-901234.jpg" alt="Learn More">',
    '  </td></tr>',
    '</table>',
    '<table class="mailpiece">',
    '  <tr><td>',
    '    <p>FROM: <span id="campaign-from-span-id">Valpak</span></p>',
    '    <img src="cid:mailer-556677.jpg" alt="Valpak Blue Envelope">',
    '    <p>Addressed to: Jane Doe or Current Resident — PRST STD</p>',
    '  </td></tr>',
    '</table>',
    '<table class="mailpiece">',
    '  <tr><td>',
    '    <p>FROM: <span id="campaign-from-span-id">First National Bank</span></p>',
    '    <img src="cid:940011223344-066.jpg" alt="Statement Envelope PRESORTED FIRST-CLASS">',
    '    <span class="return-address">P.O. Box 1500, Wilmington, DE 19899</span>',
    '  </td></tr>',
    '</table>',
    '<table class="mailpiece">',
    '  <tr><td>',
    '    <img src="cid:778899001122-058.jpg" alt="Mailpiece Scan">',
    '  </td></tr>',
    '</table>',
    '<!-- END MAIL SECTION --><!-- START PACKAGES SECTION -->',
    '<div id="packages-section" style="display: block">',
    '  <p>FROM: <b><span id="pra-shipper-name-id">USPS Ground Advantage</span></b></p>',
    '  <p>Tracking: <a href="#">9400111899223344556677</a></p>',
    '</div>',
    '</body></html>'
  ].join('\n');
}
