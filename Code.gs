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
 * grounding, using your own API key, and only offers an email it verifies
 * on the company's own site — anything it cannot tie to the sender is
 * shown labeled unverified instead (see lookupCompanyEmail_).
 */

const PROP_KEYS = {
  USER_NAME: 'DU_USER_NAME',
  USER_ADDRESS: 'DU_USER_ADDRESS',
  // Optional email lookup: the user's own Gemini API key (BYOK). Never
  // hard-code a key in this file; the user's test key must not be used here.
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
    description: 'The ANA mail preference service (reduces prospect marketing mail; allow weeks to 90 days).'
  },
  {
    name: 'CatalogChoice.org',
    url: 'https://www.catalogchoice.org/',
    description: 'Free, per-company catalog opt-outs (allow up to 90 days to take effect).'
  },
  {
    name: 'DirectMail.com',
    url: 'https://www.directmail.com/mail_preference/',
    description: 'National Do Not Mail List — removes you from lists DirectMail.com resells (online form only; not forwarded to other sources).'
  }
];

/**
 * Built-in directory of known opt-out contacts, starting with the registries
 * and common verified national mailers. Entries with `email` allow drafting an
 * opt-out email directly; entries with only `webUrl`/`mailingAddress` fall back
 * to showing the address and web opt-out link.
 */
const KNOWN_SENDER_DIRECTORY = [
  // Each entry has two alias lists:
  // - `aliases`: matched against a digest sender name (a short name, not
  //   free text). Short generic aliases ('save', 'giant', 'spectrum',
  //   'ana') only match when the whole sender name equals the alias —
  //   otherwise "Save the Children" would match Save/Valassis, "Giant
  //   Eagle" would match Giant, and "Spectrum Health" would match
  //   Spectrum. See SHORT_GENERIC_ALIASES in lookupKnownSender_.
  // - `ocrAliases`: matched against raw OCR text from an envelope scan,
  //   so only distinctive aliases belong here — a bare 'save' would match
  //   "SAVE 20% today", 'giant' would match "Giant savings inside", and
  //   'ana' would match "Ana Lopez". Never add a generic word here.
  {
    aliases: ['optoutprescreen', 'opt out prescreen'],
    ocrAliases: ['optoutprescreen', 'opt out prescreen'],
    displayName: 'OptOutPrescreen (Credit Bureaus)',
    email: '',
    webUrl: 'https://www.optoutprescreen.com/',
    mailingAddress: 'OptOutPrescreen.com\nPhone: 1-888-567-8688 (5-year online/phone; permanent via signed mail-in form)',
    notes: 'Covers prescreened credit and insurance offers from Equifax, Experian, Innovis, and TransUnion.'
  },
  {
    aliases: ['dmachoice', 'dma choice', 'ana', 'association of national advertisers'],
    ocrAliases: ['dmachoice', 'dma choice', 'association of national advertisers'],
    displayName: 'DMAchoice (Association of National Advertisers)',
    email: '',
    webUrl: 'https://www.dmachoice.org/',
    mailingAddress: 'DMAchoice\nConsumer Preferences\nP.O. Box 900\nCos Cob, CT 06807',
    notes: 'Register at DMAchoice.org (10 years, nominal fee) or mail the form to the address above. Do NOT email opt-outs: ethics@ana.net is the ANA ethics-complaints inbox, not a registration channel.'
  },
  {
    aliases: ['catalogchoice', 'catalog choice', 'story of stuff'],
    ocrAliases: ['catalogchoice', 'catalog choice', 'story of stuff'],
    displayName: 'CatalogChoice',
    email: '',
    webUrl: 'https://www.catalogchoice.org/',
    mailingAddress: 'CatalogChoice\nc/o The Story of Stuff Project\n1442 Walnut St, #272\nBerkeley, CA 94709',
    notes: 'Submit per-catalog opt-outs free at CatalogChoice.org.'
  },
  {
    aliases: ['aarp'],
    ocrAliases: ['aarp'],
    displayName: 'AARP',
    email: 'member@aarp.org',
    webUrl: 'https://www.aarp.org/',
    mailingAddress: 'AARP Membership Center\n3200 E. Carson St.\nLakewood, CA 90712',
    notes: 'Include your full name and mailing address exactly as printed. Allow 4–6 weeks.'
  },
  {
    aliases: ['uline'],
    ocrAliases: ['uline'],
    displayName: 'Uline',
    email: 'customer.service@uline.com',
    webUrl: 'https://www.uline.com/Help/Catalog',
    mailingAddress: 'Uline\n12575 Uline Dr.\nPleasant Prairie, WI 53158',
    notes: 'Email customer.service@uline.com or use uline.com/Help/Catalog. Allow 6–8 weeks.'
  },
  {
    aliases: ['valpak'],
    ocrAliases: ['valpak'],
    displayName: 'Valpak',
    email: '',
    webUrl: 'https://www.valpak.com/remove-address',
    mailingAddress: 'Valpak Coupons Mailing List Opt-Out\n8605 Largo Lakes Dr.\nLargo, FL 33773',
    notes: 'Valpak uses a web removal form (valpak.com/remove-address) or phone (1-800-237-6266). Note: Current Resident mail cannot always be opted out.'
  },
  {
    aliases: ['save', 'save.com', 'valassis', 'retailmenot everyday', 'redplum'],
    ocrAliases: ['save.com', 'valassis', 'retailmenot everyday', 'redplum'],
    displayName: 'Save / Valassis (formerly RetailMeNot Everyday / RedPlum)',
    email: '',
    webUrl: 'https://www.save.com/delivery-options',
    mailingAddress: 'Valassis Direct Mail / Save.com Opt-Out\n19975 Victor Parkway\nLivonia, MI 48152',
    notes: 'Use save.com/delivery-options or call 1-800-345-8048. Allow up to 6 weeks; the opt-out lasts 5 years, then must be renewed. (The old /mailing/delivery-options URL is dead.)'
  },
  {
    aliases: ['spectrum', 'charter communications'],
    // 'spectrum' was dropped from ocrAliases: it matches unrelated OCR
    // text ("Full Spectrum Lawn Care"). Spectrum is the trade name of
    // Charter Communications, so the parent name is the distinctive OCR
    // phrase. A Spectrum envelope that only says "Spectrum" will not
    // auto-match; the name then has to be entered by hand.
    ocrAliases: ['charter communications'],
    displayName: 'Spectrum (Charter Communications)',
    email: '',
    webUrl: 'https://www.spectrum.com/policies/your-privacy-rights-opt-out.html',
    mailingAddress: 'Charter Communications / Spectrum Privacy Opt-Out\n400 Washington Blvd.\nStamford, CT 06902',
    notes: 'Use Spectrum’s Do Not Mail privacy form or call 1-833-845-3726. Allow up to 60 days.'
  },
  {
    aliases: ['giant food stores', 'giant food', 'giant', 'the giant company'],
    ocrAliases: ['giant food stores', 'giant food', 'the giant company'],
    displayName: 'Giant Food Stores (The GIANT Company)',
    email: 'info@giantfoodstores.com',
    webUrl: 'https://giantfoodstores.com/privacy-center',
    mailingAddress: 'The GIANT Company\n1149 Harrisburg Pike\nCarlisle, PA 17013',
    notes: 'No published opt-out email: info@giantfoodstores.com is their general customer-service email. The official opt-out route is the Privacy Center form or 1-888-814-4268. Allow up to 3 months.'
  },
  {
    aliases: ['ambler ambulance', 'community ambulance association of ambler', 'community ambulance association', 'caaa'],
    ocrAliases: ['ambler ambulance', 'community ambulance association of ambler', 'community ambulance association', 'caaa'],
    displayName: 'Community Ambulance Association of Ambler (Ambler Ambulance)',
    email: 'support@amblerambulance.org',
    webUrl: 'https://amblerambulance.org/',
    mailingAddress: 'Community Ambulance Association of Ambler\n1414 E Butler Pike\nP.O. Box 98\nAmbler, PA 19002',
    notes: 'Local nonprofit ambulance association. support@amblerambulance.org is their published general email (also 215-643-6517).'
  },
  {
    aliases: ['capital one', 'capitalone'],
    ocrAliases: ['capital one', 'capitalone'],
    displayName: 'Capital One',
    email: '',
    webUrl: 'https://www.optoutprescreen.com/',
    mailingAddress: 'Capital One\nP.O. Box 85149\nRichmond, VA 23295-0001',
    notes: 'Pre-qualified credit offers: opt out at OptOutPrescreen.com or 1-888-567-8688 (the credit bureaus\' opt-out, 5 years online or permanent by mail). Direct postal-marketing opt-out: call Capital One at 1-888-817-2970. Return address verified from the Dec 18, 2026 envelope scan.'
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
 * Gmail contextual trigger fired when a message is opened.
 * Activates digest parsing only for USPS Informed Delivery daily digest emails.
 *
 * @param {Object} e Apps Script Gmail event object.
 * @return {CardService.Card[]}
 */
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
  return (
    normalizedFrom.indexOf('email.informeddelivery.usps.com') !== -1 ||
    normalizedSubject.indexOf('your daily digest') === 0
  );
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
 * the parsed mailpieces (sender, scan vs campaign, junk flags, packages, counts),
 * so parsing can be verified without sending anything.
 *
 * @param {string} sampleHtml Raw HTML string from a USPS Informed Delivery digest.
 * @return {Object} Parsed digest structure { counts, mailpieces, packages, droppedCampaignImages }.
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
 * Core deterministic parser for USPS Informed Delivery digest HTML.
 *
 * Rules:
 * - Sender name comes from FROM: heading (`campaign-from-span-id`) or fallback FROM: label.
 * - Package shipper name (`pra-shipper-name-id`) and tracking number (`pra-tracking-number-id`).
 * - Counts in `total-mailpieces` and `total-packages` spans.
 * - Separate real envelope scans from ads by filename:
 *   KEEP `<serial>-0NN.jpg` (real scan, e.g. -066, -067, -058, -068; never key on -068);
 *   DROP `mailer-<campaignid>.jpg` and `content-<campaignid>.jpg` (advertiser art).
 * - Junk flag: badge JUNK if addressed to "or Current Resident" or indicia says "PRST STD",
 *   and do NOT flag "Presorted First-Class".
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
  const totalPackagesRaw = extractSpanTextByIdPrefix_(cleanedHtml, 'total-packages');

  // 2. Packages
  const shippers = extractAllSpanMatchesByIdPrefix_(cleanedHtml, 'pra-shipper-name-id');
  const trackings = extractAllSpanMatchesByIdPrefix_(cleanedHtml, 'pra-tracking-number-id');
  const packages = [];
  const pkgCount = Math.max(shippers.length, trackings.length);
  for (let i = 0; i < pkgCount; i++) {
    const shipper = shippers[i] ? shippers[i].text : 'Package';
    const tracking = trackings[i] ? trackings[i].text : '';
    if (shipper || tracking) {
      packages.push({
        shipper: shipper || 'Unknown Shipper',
        trackingNumber: tracking || 'Unavailable'
      });
    }
  }

  // Isolate mailpiece section before packages if package markers exist
  let mailSectionEnd = cleanedHtml.length;
  if (shippers.length > 0) {
    mailSectionEnd = Math.min(mailSectionEnd, shippers[0].index);
  }
  if (trackings.length > 0) {
    mailSectionEnd = Math.min(mailSectionEnd, trackings[0].index);
  }
  const mailHtml = cleanedHtml.slice(0, mailSectionEnd);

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
    if (senderText && !/^from:?$/i.test(senderText)) {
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
      isPresortedFirstClass: junkInfo.isPresortedFirstClass,
      junkReasons: junkInfo.reasons
    });
  }

  const parsedMailCount = parseInt(totalMailpiecesRaw, 10);
  const parsedPkgCount = parseInt(totalPackagesRaw, 10);

  return {
    counts: {
      mailpieces: isNaN(parsedMailCount) ? mailpieces.length : parsedMailCount,
      packages: isNaN(parsedPkgCount) ? packages.length : parsedPkgCount
    },
    mailpieces: mailpieces,
    packages: packages,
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
 * Detects junk indicia ("or Current Resident" and "PRST STD") while ensuring
 * Presorted First-Class pieces are NOT flagged.
 *
 * @param {string} text
 * @return {Object}
 */
function detectJunkIndicia_(text) {
  const source = String(text || '');
  const isCurrentResident = /\bor\s+current\s+resident\b/i.test(source);
  const isPrstStd = /\b(?:PRST\s*STD|PRESORTED\s+STANDARD|STD\s+PRST)\b/i.test(source);
  const isPresortedFirstClass = /\b(?:PRESORTED\s+FIRST[- ]?CLASS|PRST\s+FIRST[- ]?CLASS|FIRST[- ]?CLASS\s+MAIL)\b/i.test(source);

  const reasons = [];
  if (isCurrentResident) {
    reasons.push('Addressed to "or Current Resident"');
  }
  if (isPrstStd && !isPresortedFirstClass) {
    reasons.push('PRST STD (Bulk Marketing Mail)');
  }

  return {
    isJunk: reasons.length > 0,
    isCurrentResident: isCurrentResident,
    isPrstStd: isPrstStd,
    isPresortedFirstClass: isPresortedFirstClass,
    reasons: reasons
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
  const explicitMatch = String(sliceHtml || '').match(
    /<(?:span|div|p)[^>]*(?:id|class)=["'][^"']*return-address[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div|p)>/i
  );
  if (explicitMatch) {
    const cleaned = normalizeWhitespace_(decodeHtmlEntities_(stripHtmlTags_(explicitMatch[1])));
    if (cleaned) return cleaned;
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
        junkReasons: result.junkReasons || []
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
 *     isCurrentResident: boolean, isPrstStd: boolean, junkReasons: string[]}|null}
 */
function getOcrSenderHint_(messageId, scanFilename) {
  if (!messageId || !scanFilename) return null;
  const cached = getOcrCache_(messageId, scanFilename);
  if (!cached) return null;
  return {
    senderName: cached.matchedSender || '',
    returnAddress: cached.returnAddress || '',
    isJunk: !!cached.isJunk,
    isCurrentResident: !!cached.isCurrentResident,
    isPrstStd: !!cached.isPrstStd,
    junkReasons: cached.junkReasons || []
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
 *     isJunk: boolean, isCurrentResident: boolean, isPrstStd: boolean,
 *     junkReasons: string[], fromCache: boolean, error: string}}
 */
function ocrScanByFilename_(messageId, scanFilename) {
  var cached = getOcrCache_(messageId, scanFilename);
  if (cached) return cached;

  var result = { text: '', returnAddress: '', matchedSender: '', isJunk: false, isCurrentResident: false, isPrstStd: false, junkReasons: [], fromCache: false, error: '' };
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
  // A distinctive-alias match on the OCR text is a confirmed sender for
  // the opt-out flow: the digest never named this sender, so without it
  // the card would fall back to "Envelope Scan #N".
  var matched = result.text ? lookupKnownSender_(result.text, true) : null;
  result.matchedSender = matched ? matched.displayName : '';
  // The junk-mail check runs on the OCR text too, not just the digest
  // HTML: "or Current Resident" and PRST STD are printed on the envelope.
  var junk = detectJunkIndicia_(result.text);
  result.isJunk = junk.isJunk;
  result.isCurrentResident = junk.isCurrentResident;
  result.isPrstStd = junk.isPrstStd;
  result.junkReasons = junk.reasons;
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
 * those two parts. The P.O. Box is preferred because the recipient's
 * street address can appear on the same scan. Falls back to the
 * parser's pattern for clean text and for street addresses without a
 * recognized suffix.
 *
 * @param {string} text OCR text from one envelope scan.
 * @return {string} "P.O. Box 85149, Richmond, VA 23295-0001" style
 *     address, or '' when no address parts are found.
 */
function extractReturnAddressFromOcrText_(text) {
  var clean = String(text || '');
  var anchor = clean.match(/P\.?\s*O\.?\s*Box\s+\d+/i);
  var anchorIndex = -1;
  var anchorText = '';
  if (anchor) {
    anchorIndex = anchor.index;
    anchorText = anchor[0];
  } else {
    var street = clean.match(/\b\d{1,6}\s+[A-Za-z0-9.'\- ]{3,45}?\s+(?:St|Street|Rd|Road|Ave|Avenue|Ln|Lane|Dr|Drive|Blvd|Way|Ct|Court|Pike)\b\.?/i);
    if (street) {
      anchorIndex = street.index;
      anchorText = street[0];
    }
  }
  if (anchorIndex !== -1) {
    var rest = clean.substring(anchorIndex + anchorText.length, anchorIndex + anchorText.length + 500);
    // The city name stays on one line: allowing newlines here would let
    // it swallow the background print sitting above the real city.
    var city = rest.match(/([A-Za-z][A-Za-z. ]{1,30}),?\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)/);
    if (city) {
      return normalizeWhitespace_(anchorText) + ', ' + normalizeWhitespace_(city[1]) + ', ' + city[2] + ' ' + city[3];
    }
  }
  return extractReturnAddress_('', text);
}

/**
 * Handler for the "Read return address from scan" button. Shows the OCR
 * text and whatever address was found, so the user checks it instead of
 * the add-on trusting it.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleOcrScanClick(e) {
  const accessToken = getGmailAccessToken_(e);
  if (accessToken) {
    GmailApp.setCurrentMessageAccessToken(accessToken);
  }

  var params = (e && e.parameters) || {};
  if (!params.messageId) {
    // No message attached: this happens when the function is run directly
    // from the editor's function dropdown, where there is no event object
    // and no button parameters. ocrScanByFilename_ would throw the cryptic
    // "Invalid argument: messageId" from getMessageById — say so plainly
    // instead.
    var noMessageCard = CardService.newCardBuilder()
      .setHeader(CardService.newCardHeader().setTitle('Scan OCR'))
      .addSection(CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText(
          'No digest message attached to this button. Open a real digest email in Gmail and tap "Read return address from scan" there — running this function directly from the editor has no message to read.'
        )
      ))
      .build();
    return CardService.newActionResponseBuilder()
      .setNavigation(CardService.newNavigation().pushCard(noMessageCard))
      .build();
  }
  var result = ocrScanByFilename_(params.messageId, params.scanFilename);
  var text;
  if (result.error) {
    // The setup advice only applies when the error actually says the API
    // is disabled or the authorization is stale. Other failures reach
    // Google fine (the export call itself, for example), so claiming the
    // API is not enabled would send the user down the wrong path.
    var advice = '';
    if (/has not been used in project|is disabled|has not been enabled/i.test(result.error)) {
      advice = '\n\nThe scan itself is probably fine — this usually means the Drive API is not enabled under Services in the Apps Script editor, or the project was not re-authorized after the drive.file scope was added. Enable it, re-authorize, and tap again.';
    } else if (/not sufficient|insufficient|PERMISSION_DENIED|access denied/i.test(result.error)) {
      advice = '\n\nThis looks like a stale authorization: run any function in the Apps Script editor and approve the prompt again, then tap again.';
    }
    text = 'Drive OCR failed: ' + result.error + advice;
  } else if (result.text) {
    text = 'OCR text from ' + params.scanFilename + ':\n\n' + result.text +
      (result.returnAddress ? '\n\nAddress found: ' + result.returnAddress
                            : '\n\nNo address pattern found — check the text above.');
  } else {
    text = 'OCR returned no text for this scan. The image may be too dark, angled, or low-resolution.';
  }
  var cardBuilder = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Scan OCR: ' + (params.senderName || 'Envelope')))
    .addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(escapeHtml_(text).replace(/\n/g, '<br>'))
    ));

  // The junk-mail check runs on the OCR text too: "or Current Resident"
  // and PRST STD are printed on the envelope, and the digest HTML may
  // not have mentioned them.
  if (result.text && result.isJunk) {
    let junkText = '<font color="#D93025"><b>JUNK</b></font> — ' +
      escapeHtml_((result.junkReasons || []).join('; ')) + '.';
    if (result.isCurrentResident) {
      junkText += ' <i>Note: Mail addressed to "or Current Resident" cannot be opted out of.</i>';
    } else {
      junkText += ' <i>Bulk Marketing Mail (PRST STD). Note: "or Current Resident" mail cannot be opted out of.</i>';
    }
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(junkText)
    ));
  }

  // Match the OCR text against the known-sender directory, so a scan whose
  // sender the digest never names can still offer a known opt-out contact.
  // Distinctive aliases only: OCR text is free-form envelope copy, and a
  // generic alias would match unrelated words. Shown as a suggestion —
  // the user checks the match before using it.
  var known = result.text ? lookupKnownSender_(result.text, true) : null;
  if (known) {
    var profile = getUserProfile_();
    var matchSection = CardService.newCardSection()
      .setHeader('Matched Sender — check this is right')
      .addWidget(
        CardService.newDecoratedText()
          .setTopLabel(known.displayName)
          .setText(known.email || 'No known email — use the opt-out page below.')
          .setWrapText(true)
      );
    if (known.notes) {
      matchSection.addWidget(
        CardService.newTextParagraph().setText('<i>' + escapeHtml_(known.notes) + '</i>')
      );
    }
    if (known.email) {
      matchSection.addWidget(
        CardService.newTextButton()
          .setText('Create Opt-Out Email Draft')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setComposeAction(
            CardService.newAction()
              .setFunctionName('handleCreateOptOutDraft')
              .setParameters({
                recipient: known.email,
                senderName: known.displayName,
                userName: profile.name,
                userAddress: profile.address
              }),
            CardService.ComposedEmailType.STANDALONE_DRAFT
          )
      );
    }
    if (known.webUrl) {
      matchSection.addWidget(
        CardService.newTextButton()
          .setText('Open ' + known.displayName + ' Opt-Out Page')
          .setOpenLink(CardService.newOpenLink().setUrl(known.webUrl))
      );
    }
    cardBuilder.addSection(matchSection);
  }

  // Carry the OCR return address into the opt-out flow: it opens the
  // opt-out card with this address already filled in. When the scan had
  // no confirmed sender match, that card asks for the company name first
  // instead of using "Envelope Scan #N".
  if (result.text && result.returnAddress) {
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextButton()
        .setText('Opt Out Using This Return Address')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('handleOptOutClick')
            .setParameters({
              senderName: known ? known.displayName : '',
              hasExplicitSender: known ? 'true' : 'false',
              returnAddress: result.returnAddress,
              isJunk: result.isJunk ? 'true' : 'false',
              isCurrentResident: result.isCurrentResident ? 'true' : 'false',
              isRealScan: 'true',
              messageId: String(params.messageId || ''),
              scanFilename: String(params.scanFilename || '')
            })
        )
    ));
  }

  var card = cardBuilder.build();
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(card))
    .build();
}

/* ==========================================================================
 * EMAIL LOOKUP (GEMINI + VERIFICATION)
 * ========================================================================== */

/**
 * Returns the Gemini API key for email lookup: the user's own key from User
 * Properties first (BYOK), falling back to a production key in Script
 * Properties if one is ever set. Never returns a hard-coded key, and never
 * uses the user's test key.
 *
 * @return {string}
 */
function getLookupApiKey_() {
  const userKey = PropertiesService.getUserProperties().getProperty(PROP_KEYS.LOOKUP_API_KEY) || '';
  if (userKey.trim()) return userKey.trim();
  const scriptKey = PropertiesService.getScriptProperties().getProperty(PROP_KEYS.LOOKUP_API_KEY) || '';
  return scriptKey.trim();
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
    .setNavigation(CardService.newNavigation().updateCard(buildHomepageCard_()))
    .setNotification(CardService.newNotification().setText('Saved Gemini API key. Email lookup is ready.'))
    .build();
}

function handleClearLookupKeyClick(e) {
  PropertiesService.getUserProperties().deleteProperty(PROP_KEYS.LOOKUP_API_KEY);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildHomepageCard_()))
    .setNotification(CardService.newNotification().setText('Cleared saved key.'))
    .build();
}

function handleOpenHomepage(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildHomepageCard_()))
    .build();
}

function handleGoBack(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().popCard())
    .build();
}

/**
 * Looks up a company's published contact email: Gemini with Google Search
 * grounding finds a candidate and its source page; the page is then fetched
 * and the email must appear verbatim on it before it is offered. The LLM
 * finds; the fetch verifies. Only verified results are cached.
 *
 * @param {string} senderName
 * @param {string} returnAddress
 * @return {{status: string, email: string, sourceUrl: string, pageUrl: string, message: string, cached: boolean}}
 *   status: 'found' | 'page_only' | 'not_found' | 'no_key' | 'error'
 */
function lookupCompanyEmail_(senderName, returnAddress) {
  const key = normalizeSenderKey_(senderName);
  if (key) {
    const cached = getLookupCache_(key);
    if (cached) {
      // A saved lookup is re-checked against its source page before being
      // shown again: pages change, and a stale verification must not be
      // offered as current.
      let status = 'not_found';
      try {
        status = verifyEmailOnPage_(cached.email, cached.sourceUrl, senderName);
      } catch (err) {
        status = 'not_found';
      }
      if (status === 'verified') {
        cached.cached = true;
        return cached;
      }
      if (status === 'unverified') {
        return { status: 'unverified', email: cached.email, sourceUrl: cached.sourceUrl, pageUrl: '', message: '', cached: true };
      }
      // The email is gone from its source page: drop the stale entry and
      // run a fresh lookup below.
      deleteLookupCache_(key);
    }
  }

  const apiKey = getLookupApiKey_();
  if (!apiKey) {
    return { status: 'no_key', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false };
  }

  let candidate;
  try {
    candidate = findCompanyEmailViaGemini_(apiKey, senderName, returnAddress);
  } catch (err) {
    return { status: 'error', email: '', sourceUrl: '', pageUrl: '', message: 'Gemini lookup failed: ' + err.message, cached: false };
  }

  if (candidate && candidate.email && candidate.sourceUrl) {
    let status = 'not_found';
    try {
      status = verifyEmailOnPage_(candidate.email, candidate.sourceUrl, senderName);
    } catch (err) {
      status = 'not_found';
    }
    if (status === 'verified') {
      const result = { status: 'found', email: candidate.email, sourceUrl: candidate.sourceUrl, pageUrl: '', message: '', cached: false };
      if (key) setLookupCache_(key, result);
      return result;
    }
    if (status === 'unverified') {
      // The address is on the cited page, but the page cannot be tied to
      // the sender. Offer it labeled unverified — never as verified — and
      // do not cache it as a found result.
      return { status: 'unverified', email: candidate.email, sourceUrl: candidate.sourceUrl, pageUrl: '', message: '', cached: false };
    }
    // Email not on its cited page at all: never offer it. Fall through
    // to the page-only path if the search found an opt-out page instead.
  }

  if (candidate && candidate.pageUrl) {
    let pageOk = false;
    try {
      pageOk = checkPageExists_(candidate.pageUrl);
    } catch (err) {
      pageOk = false;
    }
    if (pageOk) {
      return { status: 'page_only', email: '', sourceUrl: '', pageUrl: candidate.pageUrl, message: '', cached: false };
    }
  }

  return { status: 'not_found', email: '', sourceUrl: '', pageUrl: '', message: '', cached: false };
}

/**
 * Calls the Gemini API (generateContent, Google Search grounding) for a
 * company's published contact email. Returns {email, sourceUrl, pageUrl}
 * with empty strings when the model reports nothing published.
 *
 * @param {string} apiKey
 * @param {string} senderName
 * @param {string} returnAddress
 * @return {{email: string, sourceUrl: string, pageUrl: string}}
 */
function findCompanyEmailViaGemini_(apiKey, senderName, returnAddress) {
  const prompt =
    'Find the published customer-service or opt-out contact email for the company "' + senderName + '"' +
    (returnAddress ? ' (mailing address on the envelope: ' + returnAddress + ')' : '') +
    '. Reply with JSON only: {"email": "the email address or null", ' +
    '"sourceUrl": "the URL of the page the email is published on, or null", ' +
    '"optOutPageUrl": "the URL of the official opt-out or contact page if no email is published, or null"}. ' +
    'If no email is published anywhere, set email to null and say so — never invent an address.';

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
    throw new Error('Gemini API returned HTTP ' + code);
  }

  const data = JSON.parse(response.getContentText() || '{}');
  const candidate = (data.candidates && data.candidates[0]) || {};
  const text = ((candidate.content && candidate.content.parts) || [])
    .map(function (p) { return p.text || ''; }).join('\n');

  // Prefer the grounding sources the model actually cited.
  const groundedUrls = [];
  const chunks = (candidate.groundingMetadata && candidate.groundingMetadata.groundingChunks) || [];
  chunks.forEach(function (ch) {
    if (ch.web && ch.web.uri) groundedUrls.push(ch.web.uri);
  });

  const parsed = parseLookupJson_(text);
  let email = (parsed && parsed.email) || '';
  let sourceUrl = (parsed && parsed.sourceUrl) || '';
  const pageUrl = (parsed && parsed.optOutPageUrl) || '';

  if (!email) {
    const emailMatch = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (emailMatch) email = emailMatch[0];
  }
  if (email && !sourceUrl && groundedUrls.length > 0) {
    sourceUrl = groundedUrls[0];
  }
  return { email: email, sourceUrl: sourceUrl, pageUrl: pageUrl };
}

/**
 * Extracts the JSON object from the model's reply text, if any.
 *
 * @param {string} text
 * @return {{email: string, sourceUrl: string, optOutPageUrl: string}|null}
 */
function parseLookupJson_(text) {
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1));
    return {
      email: (obj.email && String(obj.email)) || '',
      sourceUrl: (obj.sourceUrl && String(obj.sourceUrl)) || '',
      optOutPageUrl: (obj.optOutPageUrl && String(obj.optOutPageUrl)) || ''
    };
  } catch (err) {
    return null;
  }
}

/**
 * Fetches a page and checks the email appears verbatim on it (raw HTML,
 * entity-decoded text, and hex-entity-decoded text). The page must also
 * belong to the sender: the page's registered domain must match the
 * whole company name, or a domain listed for a known sender (see
 * hostMatchesSender_). A matching email domain alone is not enough —
 * help@random-blog.com on random-blog.com says nothing about "Acme".
 *
 * @param {string} email
 * @param {string} url
 * @param {string} senderName
 * @return {'verified'|'unverified'|'not_found'} 'unverified' means the
 *     email is on the page but the page cannot be tied to the sender;
 *     'not_found' means the email is not on the page or the page did not
 *     load.
 */
function verifyEmailOnPage_(email, url, senderName) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || cleanEmail.indexOf('@') === -1) return 'not_found';
  const host = hostFromUrl_(url);
  if (!host) return 'not_found';

  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (response.getResponseCode() !== 200) return 'not_found';
  const html = response.getContentText() || '';
  const decoded = decodeHtmlEntities_(html).replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
    return String.fromCharCode(parseInt(hex, 16));
  });
  const found = html.toLowerCase().indexOf(cleanEmail) !== -1 ||
    decoded.toLowerCase().indexOf(cleanEmail) !== -1;
  if (!found) return 'not_found';

  const emailDomain = cleanEmail.split('@')[1];
  const hostIsEmailDomain = host === emailDomain || host.endsWith('.' + emailDomain);
  if (hostMatchesSender_(host, senderName)) return 'verified';
  if (hostIsEmailDomain && domainMatchesSender_(emailDomain, senderName)) return 'verified';
  return 'unverified';
}

/**
 * Checks a URL fetches successfully (2xx/3xx). Used for the opt-out-page
 * fallback, where only the page's existence is verified.
 *
 * @param {string} url
 * @return {boolean}
 */
function checkPageExists_(url) {
  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  const code = response.getResponseCode();
  return code >= 200 && code < 400;
}

/**
 * Extracts the host (without www.) from a URL, or '' when unparseable.
 *
 * @param {string} url
 * @return {string}
 */
function hostFromUrl_(url) {
  const m = String(url || '').trim().toLowerCase().match(/^https?:\/\/([^\/:?#]+)/);
  if (!m) return '';
  return m[1].replace(/^www\./, '');
}

/**
 * Filler words dropped from a company name when building a slug or
 * checking whether a host belongs to the sender.
 */
const COMPANY_SLUG_STOPWORDS = ['the', 'company', 'inc', 'llc', 'corp', 'corporation', 'co', 'ltd', 'stores', 'store', 'group', 'association', 'of', 'and'];

/**
 * The distinctive words of a company name: lowercased, punctuation
 * stripped, filler words dropped.
 *
 * @param {string} name
 * @return {string[]}
 */
function distinctiveSenderWords_(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter(function (w) {
      return w && COMPANY_SLUG_STOPWORDS.indexOf(w) === -1;
    });
}

/**
 * Builds a slug from a company name for domain matching: lowercased words
 * joined, dropping common filler words (the, company, inc, stores, ...).
 *
 * @param {string} name
 * @return {string}
 */
function companySlug_(name) {
  return distinctiveSenderWords_(name).join('');
}

/**
 * The registered domain (eTLD+1) of a host, approximated by taking the
 * last two labels — three when the second-to-last label is a common
 * two-part public suffix (co.uk, com.au, ...). Subdomains are dropped,
 * so support.acme.com and acme.com give the same registered domain.
 * This is an approximation, not a public-suffix-list lookup.
 *
 * @param {string} host
 * @return {string}
 */
function registeredDomain_(host) {
  const labels = String(host || '').toLowerCase().split('.').filter(function (l) { return l; });
  if (labels.length <= 2) return labels.join('.');
  const twoPartSuffixes = ['co', 'com', 'org', 'net', 'gov', 'ac', 'edu'];
  if (twoPartSuffixes.indexOf(labels[labels.length - 2]) !== -1) {
    return labels.slice(-3).join('.');
  }
  return labels.slice(-2).join('.');
}

/**
 * Whether a host belongs to the sender. A single shared word is not
 * enough — 'bank' in bankrate.com says nothing about "First National
 * Bank", 'capital' in capitalgazette.com says nothing about "Capital
 * One", and 'american' in american-removals.com says nothing about the
 * "American Cancer Society". Two ways to match:
 *   1. the registered domain's label (hyphens stripped) equals the
 *      whole company-name slug, e.g. firstnationalbank.com for
 *      "First National Bank", or
 *   2. the registered domain equals a domain listed for a known sender
 *      (the KNOWN_SENDER_DIRECTORY entry's webUrl), e.g.
 *      giantfoodstores.com for "Giant Food Stores" — the slug there
 *      is "giantfood", so the listed domain is what ties the page to
 *      the sender.
 * Anything else returns false and the result is labeled unverified,
 * not trusted.
 *
 * @param {string} host
 * @param {string} senderName
 * @return {boolean}
 */
function hostMatchesSender_(host, senderName) {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  const reg = registeredDomain_(h);
  const label = reg.split('.')[0].replace(/-/g, '');
  const slug = companySlug_(senderName);
  if (slug && label === slug) return true;
  const known = lookupKnownSender_(senderName, false);
  if (known && known.webUrl) {
    const knownReg = registeredDomain_(hostFromUrl_(known.webUrl));
    if (knownReg && knownReg === reg) return true;
  }
  return false;
}

/**
 * Whether an email domain plausibly belongs to the sender (same test as
 * the host, applied to the domain).
 *
 * @param {string} domain
 * @param {string} senderName
 * @return {boolean}
 */
function domainMatchesSender_(domain, senderName) {
  return hostMatchesSender_(domain, senderName);
}

/**
 * Saved lookup results expire after 30 days: a verified email can go
 * stale, and a missing timestamp means the entry predates expiry
 * tracking, so it is treated as expired too.
 */
const LOOKUP_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function getLookupCache_(senderKey) {
  try {
    const raw = PropertiesService.getUserProperties().getProperty(PROP_KEYS.LOOKUP_CACHE_PREFIX + senderKey);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.status !== 'found' || !obj.email) return null;
    if (!obj.savedAt || (Date.now() - obj.savedAt > LOOKUP_CACHE_MAX_AGE_MS)) return null;
    return obj;
  } catch (err) {
    return null;
  }
}

function setLookupCache_(senderKey, result) {
  try {
    PropertiesService.getUserProperties().setProperty(
      PROP_KEYS.LOOKUP_CACHE_PREFIX + senderKey,
      JSON.stringify({ status: 'found', email: result.email, sourceUrl: result.sourceUrl, pageUrl: '', message: '', cached: false, savedAt: Date.now() })
    );
  } catch (err) {
    // Cache is best-effort; a failure here must not break the lookup.
  }
}

function deleteLookupCache_(senderKey) {
  try {
    PropertiesService.getUserProperties().deleteProperty(PROP_KEYS.LOOKUP_CACHE_PREFIX + senderKey);
  } catch (err) {
    // Best-effort; a stale entry that cannot be deleted simply expires.
  }
}

function handleFindCompanyEmailClick(e) {
  const accessToken = getGmailAccessToken_(e);
  if (accessToken) {
    GmailApp.setCurrentMessageAccessToken(accessToken);
  }

  const params = (e && e.parameters) || {};
  const senderName = params.senderName || 'Sender';
  const returnAddress = params.returnAddress || '';

  // A contact lookup needs a real company name: "Envelope Scan #N" would
  // send Gemini searching for a company that does not exist. The opt-out
  // card asks for the name first, so reaching this point unnamed means
  // the card was opened another way.
  if (!params.senderName || /^Envelope Scan #/i.test(params.senderName) || params.senderName === 'Advertiser Campaign') {
    const cardBuilder = CardService.newCardBuilder()
      .setHeader(CardService.newCardHeader().setTitle('Find Contact Email'));
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        'A company name is needed first — the digest did not name this sender. Go back and enter the company name as printed on the envelope, then tap "Find Contact Email".'
      )
    ));
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextButton()
        .setText('Go Back')
        .setOnClickAction(CardService.newAction().setFunctionName('handleGoBack'))
    ));
    const card = cardBuilder.build();
    return CardService.newActionResponseBuilder()
      .setNavigation(CardService.newNavigation().pushCard(card))
      .build();
  }

  let result;
  try {
    result = lookupCompanyEmail_(senderName, returnAddress);
  } catch (err) {
    result = { status: 'error', email: '', sourceUrl: '', pageUrl: '', message: 'Lookup failed: ' + err.message, cached: false };
  }

  const profile = getUserProfile_();
  const cardBuilder = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Find Contact Email: ' + senderName));

  if (result.status === 'no_key') {
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        'Email lookup needs your own Gemini API key. Add it in the "Email Lookup (Optional)" section on the add-on home card — it is stored privately in your own account settings and is only sent to Google\'s Gemini API when you tap the button.'
      )
    ));
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextButton()
        .setText('Open Home Card')
        .setOnClickAction(CardService.newAction().setFunctionName('handleOpenHomepage'))
    ));
  } else if (result.status === 'found') {
    const section = CardService.newCardSection()
      .setHeader('Verified — check this is right')
      .addWidget(
        CardService.newDecoratedText()
          .setTopLabel('Published contact email')
          .setText(result.email)
          .setWrapText(true)
      )
      .addWidget(
        CardService.newTextParagraph().setText(
          'Verified: this address appears on the company\'s own site — <a href="' + escapeHtml_(result.sourceUrl) + '">source page</a>.' +
          (result.cached ? ' (from your saved lookups)' : '')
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
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Not Right — Go Back')
          .setOnClickAction(CardService.newAction().setFunctionName('handleGoBack'))
      );
    cardBuilder.addSection(section);
  } else if (result.status === 'unverified') {
    const section = CardService.newCardSection()
      .setHeader('Not verified — check this is right')
      .addWidget(
        CardService.newDecoratedText()
          .setTopLabel('Unverified contact email')
          .setText(result.email)
          .setWrapText(true)
      )
      .addWidget(
        CardService.newTextParagraph().setText(
          'This address appears on <a href="' + escapeHtml_(result.sourceUrl) + '">this page</a>, but the add-on could not confirm the page belongs to ' + escapeHtml_(senderName) + '. It may be the right contact, or it may belong to someone else — check the page yourself before using it.' +
          (result.cached ? ' (from your saved lookups, re-checked just now)' : '')
        )
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Use This Email Anyway')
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
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Not Right — Go Back')
          .setOnClickAction(CardService.newAction().setFunctionName('handleGoBack'))
      );
    cardBuilder.addSection(section);
  } else if (result.status === 'page_only') {
    cardBuilder.addSection(CardService.newCardSection()
      .setHeader('No published email — opt-out page found')
      .addWidget(
        CardService.newTextParagraph().setText(
          'No contact email is published for this company, but an official opt-out page was found. Use the page below, or enter an email yourself on the previous card.'
        )
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Open Official Opt-Out Page')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOpenLink(CardService.newOpenLink().setUrl(result.pageUrl))
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Go Back')
          .setOnClickAction(CardService.newAction().setFunctionName('handleGoBack'))
      ));
  } else if (result.status === 'not_found') {
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        'No published contact email was found for this company. Many companies only offer a web form or a phone number — check the return address on the envelope, or enter an email yourself on the previous card.'
      )
    ));
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextButton()
        .setText('Go Back')
        .setOnClickAction(CardService.newAction().setFunctionName('handleGoBack'))
    ));
  } else {
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        'Email lookup failed: ' + escapeHtml_(result.message || 'unknown error') +
        ' If this mentions permissions, the project may need re-authorizing with the new scope. You can still enter an email yourself on the previous card.'
      )
    ));
    cardBuilder.addSection(CardService.newCardSection().addWidget(
      CardService.newTextButton()
        .setText('Go Back')
        .setOnClickAction(CardService.newAction().setFunctionName('handleGoBack'))
    ));
  }

  const card = cardBuilder.build();
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(card))
    .build();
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
    .setHeader(CardService.newCardHeader().setTitle('Digest Unsubscriber'))
    .addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText(
          'This add-on only works on USPS Informed Delivery daily digest emails (from email.informeddelivery.usps.com or subject starting with "Your Daily Digest").'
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
        .setTitle('Digest Unsubscriber')
        .setSubtitle('USPS Informed Delivery helper')
    )
    .addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText(
          'Open a USPS Informed Delivery daily digest email (from email.informeddelivery.usps.com or subject starting with "Your Daily Digest") to inspect senders and create opt-out requests.'
        )
      )
    );

  // Optional email lookup settings (BYOK): the user's own Gemini API key,
  // stored in their own User Properties. Never pre-filled; only a status line.
  const lookupKeySet = !!getLookupApiKey_();
  const lookupSection = CardService.newCardSection()
    .setHeader('Email Lookup (Optional)')
    .addWidget(
      CardService.newTextParagraph().setText(
        'The "Find contact email" button searches the web for a company\'s published contact email. ' +
        'It needs your own Gemini API key (get one at Google AI Studio; the key needs billing enabled for Search grounding, ' +
        'which includes 5,000 free grounded searches a month). The key is stored privately in your own account settings and is only sent to Google\'s Gemini API when you tap the button. ' +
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
function buildDigestCard_(digestData, messageMeta) {
  const counts = digestData.counts || { mailpieces: 0, packages: 0 };
  const subtitle =
    counts.mailpieces + ' mailpiece' + (counts.mailpieces === 1 ? '' : 's') +
    ' • ' +
    counts.packages + ' package' + (counts.packages === 1 ? '' : 's');

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Digest Unsubscriber')
        .setSubtitle(subtitle)
    );

  // Honest expectations banner (never offer to unsubscribe from USPS itself)
  const realitySection = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        '<b>How mail opt-outs work:</b> There is no universal unsubscribe API and no federal do-not-mail registry. ' +
        'Opt-outs work through the four national registries in the add-on\'s ⋮ menu or by contacting each sender directly. ' +
        'Registry requests take weeks to take effect, catalog opt-outs take up to 90 days, and mail from a company you already do business with must go to that company directly.'
      )
    );
  card.addSection(realitySection);

  // Enrich unnamed scans with confirmed OCR results from an earlier tap
  // in this session: a distinctive-alias sender match gives the piece a
  // real company name, and the OCR return address and junk indicia carry
  // over too. Without this, the opt-out flow would use "Envelope Scan #N"
  // as the company name.
  for (let i = 0; i < digestData.mailpieces.length; i++) {
    const piece = digestData.mailpieces[i];
    if (!piece.isRealScan || piece.hasExplicitSender) continue;
    const hint = getOcrSenderHint_(messageMeta.messageId, piece.scanFilename);
    if (!hint) continue;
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
    if (hint.isJunk && !piece.isJunk) {
      piece.isJunk = hint.isJunk;
      piece.isCurrentResident = hint.isCurrentResident;
      piece.isPrstStd = hint.isPrstStd;
      piece.junkReasons = hint.junkReasons;
    }
  }

  // Mailpieces section
  const mailSection = CardService.newCardSection()
    .setHeader('Mailpieces (' + digestData.mailpieces.length + ')');

  if (digestData.mailpieces.length === 0) {
    mailSection.addWidget(
      CardService.newTextParagraph().setText('No mailpiece blocks were detected in this digest.')
    );
  } else {
    for (let i = 0; i < digestData.mailpieces.length; i++) {
      const piece = digestData.mailpieces[i];

      if (i > 0) {
        mailSection.addWidget(CardService.newDivider());
      }

      const kindLabel = piece.isRealScan ? 'Real Envelope Scan' : 'Advertiser Campaign';
      const titleLine = '<b>' + escapeHtml_(piece.senderName) + '</b>';
      let subtitleLine = kindLabel;
      if (piece.isRealScan && piece.scanFilename) {
        subtitleLine += ' (' + escapeHtml_(piece.scanFilename) + ')';
      } else if (!piece.isRealScan) {
        subtitleLine += ' (advertiser art dropped)';
      }

      mailSection.addWidget(
        CardService.newDecoratedText()
          .setTopLabel(subtitleLine)
          .setText(titleLine)
          .setWrapText(true)
      );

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
            '<i>Real scan detected (' + escapeHtml_(piece.scanFilename || 'image') + '), no inline image attachment loaded.</i>'
          )
        );
      }

      // On-demand OCR: read the return address off the envelope scan
      // when the digest text did not provide one.
      if (piece.isRealScan && !piece.returnAddress) {
        mailSection.addWidget(
          CardService.newTextButton()
            .setText('Read return address from scan')
            .setOnClickAction(
              CardService.newAction()
                .setFunctionName('handleOcrScanClick')
                .setParameters({
                  senderName: String(piece.senderName),
                  scanFilename: String(piece.scanFilename || ''),
                  messageId: String(messageMeta.messageId || '')
                })
            )
        );
      }

      // Junk badge & explanation
      if (piece.isJunk) {
        let junkText = '<font color="#D93025"><b>JUNK</b></font> — ' +
          escapeHtml_(piece.junkReasons.join('; ')) + '.';
        if (piece.isCurrentResident) {
          junkText += ' <i>Note: Mail addressed to "or Current Resident" cannot be opted out of.</i>';
        } else {
          junkText += ' <i>Bulk Marketing Mail (PRST STD). Note: "or Current Resident" mail cannot be opted out of.</i>';
        }
        mailSection.addWidget(CardService.newTextParagraph().setText(junkText));
      }

      // Opt-out button
      const optOutParams = {
        senderName: String(piece.senderName),
        hasExplicitSender: piece.hasExplicitSender ? 'true' : 'false',
        senderFromOcr: piece.senderFromOcr ? 'true' : 'false',
        returnAddress: String(piece.returnAddress || ''),
        isJunk: piece.isJunk ? 'true' : 'false',
        isCurrentResident: piece.isCurrentResident ? 'true' : 'false',
        isRealScan: piece.isRealScan ? 'true' : 'false',
        messageId: String(messageMeta.messageId || '')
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

  // Packages section
  if (digestData.packages.length > 0 || counts.packages > 0) {
    const pkgSection = CardService.newCardSection()
      .setHeader('Inbound Packages (' + digestData.packages.length + ')');

    if (digestData.packages.length === 0) {
      pkgSection.addWidget(
        CardService.newTextParagraph().setText('Digest reports ' + counts.packages + ' package(s), no tracking details found in HTML.')
      );
    } else {
      for (let i = 0; i < digestData.packages.length; i++) {
        const pkg = digestData.packages[i];
        pkgSection.addWidget(
          CardService.newDecoratedText()
            .setTopLabel(escapeHtml_(pkg.shipper))
            .setText('Tracking: ' + escapeHtml_(pkg.trackingNumber))
            .setWrapText(true)
        );
      }
    }
    card.addSection(pkgSection);
  }

  // Profile footer section
  const profile = getUserProfile_();
  const settingsSection = CardService.newCardSection()
    .setHeader('Your Saved Info & Tools');

  if (profile.name && profile.address) {
    settingsSection.addWidget(
      CardService.newDecoratedText()
        .setTopLabel('Saved Mailing Info (stored locally in your Google account)')
        .setText(escapeHtml_(profile.name) + '\n' + escapeHtml_(profile.address))
        .setWrapText(true)
    );
  } else {
    settingsSection.addWidget(
      CardService.newTextParagraph().setText(
        'No mailing info saved yet. You will be asked once when you click Opt out.'
      )
    );
  }

  settingsSection.addWidget(
    CardService.newTextButton()
      .setText(profile.name ? 'Edit Name & Address' : 'Set Name & Address')
      .setOnClickAction(
        CardService.newAction()
          .setFunctionName('handleOpenEditProfile')
          .setParameters({ messageId: String(messageMeta.messageId || '') })
      )
  );

  card.addSection(settingsSection);
  return card.build();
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
      'Because there is no federal do-not-mail list, registering with these four services does most of the heavy lifting. ' +
      'Expect several weeks (up to 90 days for catalogs) for changes to take effect.'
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
  const continueToOptOut = Boolean(params && (params.senderName || params.hasExplicitSender === 'false'));

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Your Name & Mailing Address')
        .setSubtitle('Saved once in your Google account')
    );

  const formSection = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        'Enter your name and mailing address as it appears on your mail. ' +
        'It is stored privately in your Google Apps Script UserProperties (never sent to any external server) and reused for future opt-out drafts.'
      )
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('userName')
        .setTitle('Full Name')
        .setValue(profile.name || '')
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('userAddress')
        .setTitle('Mailing Address (Street, Apt, City, State, ZIP)')
        .setMultiline(true)
        .setValue(profile.address || '')
    );

  if (continueToOptOut) {
    formSection.addWidget(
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
              scanFilename: String(params.scanFilename || '')
            })
        )
    );
  } else {
    formSection.addWidget(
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

  card.addSection(formSection);
  return card.build();
}

/**
 * Card for an unnamed envelope scan: the digest never named the sender
 * and no OCR match confirmed one. Asks the user for the company name as
 * printed on the envelope instead of addressing anything to
 * "Envelope Scan #N", and shows the return address already found (from
 * the digest text or the OCR tap) for reference.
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
        .setSubtitle('Company name needed first')
    );

  const section = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        'The digest did not name the sender of this envelope, and the scan did not match a known sender. ' +
        'Enter the company name as printed on the envelope — the opt-out email will be addressed to them.'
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

  section
    .addWidget(
      CardService.newTextInput()
        .setFieldName('companyName')
        .setTitle('Company name')
        .setHint('e.g. Valpak')
    )
    .addWidget(
      CardService.newTextButton()
        .setText('Continue to Opt-Out')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(
          CardService.newAction()
            .setFunctionName('handleSetSenderNameAndContinue')
            .setParameters({
              returnAddress: String(returnAddress),
              isJunk: String(params.isJunk || 'false'),
              isCurrentResident: String(params.isCurrentResident || 'false'),
              isRealScan: String(params.isRealScan || 'false'),
              messageId: String(params.messageId || ''),
              scanFilename: String(params.scanFilename || '')
            })
        )
    );

  card.addSection(section);
  return card.build();
}

/**
 * Builds the per-sender opt-out card:
 * - When a known email contact exists: lets user create a Gmail draft (never sent silently).
 * - When no email contact exists: shows the return address (from envelope/directory)
 *   and lets you enter a company email to draft to.
 *
 * @param {Object} params
 * @return {CardService.Card}
 */
function buildSenderOptOutCard_(params) {
  const profile = getUserProfile_();

  // Resolve the sender name. A digest-named sender, an OCR-confirmed
  // match, or a name the user just typed all count. A placeholder like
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
  const known = lookupKnownSender_(senderName);
  const envelopeReturnAddress = params.returnAddress || '';
  const displayReturnAddress = envelopeReturnAddress || (known ? known.mailingAddress : '');

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Opt Out: ' + senderName)
        .setSubtitle(known && known.email ? 'Known email opt-out contact' : 'Direct mail / web opt-out')
    );

  // The sender name came from the envelope scan, not the digest: say so,
  // so the user checks it before trusting it.
  if (params.senderFromOcr === 'true') {
    card.addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText(
          '<i>Sender name read from the envelope scan — check it is right before using it.</i>'
        )
      )
    );
  }

  if (params.isCurrentResident === 'true') {
    card.addSection(
      CardService.newCardSection().addWidget(
        CardService.newTextParagraph().setText(
          '<font color="#D93025"><b>Heads up:</b></font> This mailpiece appears to be addressed to <b>"or Current Resident"</b>. ' +
          'Carrier-route / Current Resident mail generally cannot be opted out of through standard suppression lists.'
        )
      )
    );
  }

  if (known && known.email) {
    const emailBody = buildOptOutEmailBody_(senderName, profile.name, profile.address);
    const emailSection = CardService.newCardSection()
      .setHeader('Email Opt-Out Draft')
      .addWidget(
        CardService.newDecoratedText()
          .setTopLabel('Known Opt-Out Contact')
          .setText(known.email)
          .setWrapText(true)
      );

    if (known.notes) {
      emailSection.addWidget(
        CardService.newTextParagraph().setText('<i>' + escapeHtml_(known.notes) + '</i>')
      );
    }

    emailSection.addWidget(
      CardService.newTextParagraph().setText(
        'Clicking below opens a <b>draft</b> in Gmail addressed from you. Review it and click Send yourself — this add-on never sends mail silently.'
      )
    );

    emailSection.addWidget(
      CardService.newTextButton()
        .setText('Create Opt-Out Email Draft')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setComposeAction(
          CardService.newAction()
            .setFunctionName('handleCreateOptOutDraft')
            .setParameters({
              recipient: known.email,
              senderName: senderName,
              userName: profile.name,
              userAddress: profile.address
            }),
          CardService.ComposedEmailType.STANDALONE_DRAFT
        )
    );

    if (known.webUrl) {
      emailSection.addWidget(
        CardService.newTextButton()
          .setText('Open ' + known.displayName + ' Opt-Out Page')
          .setOpenLink(CardService.newOpenLink().setUrl(known.webUrl))
      );
    }

    emailSection.addWidget(
      CardService.newTextParagraph().setText(
        '<b>Draft preview:</b><br>' + escapeHtml_(emailBody).replace(/\n/g, '<br>')
      )
    );

    card.addSection(emailSection);
  } else {
    const mailSection = CardService.newCardSection()
      .setHeader('No Known Email Contact — Use Return Address');

    if (known && known.notes) {
      mailSection.addWidget(
        CardService.newTextParagraph().setText('<i>' + escapeHtml_(known.notes) + '</i>')
      );
    }

    if (known && known.webUrl) {
      mailSection.addWidget(
        CardService.newTextButton()
          .setText('Open Official Opt-Out Form')
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOpenLink(CardService.newOpenLink().setUrl(known.webUrl))
      );
    }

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

    const customEmailSection = CardService.newCardSection()
      .setHeader('Enter Company Email')
      .addWidget(
        CardService.newTextInput()
          .setFieldName('customRecipientEmail')
          .setTitle('Sender Privacy / Opt-Out Email')
          .setHint('e.g. privacy@company.com')
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Create Draft to This Email')
          .setComposeAction(
            CardService.newAction()
              .setFunctionName('handleCreateOptOutDraft')
              .setParameters({
                recipient: '',
                senderName: senderName,
                userName: profile.name,
                userAddress: profile.address
              }),
            CardService.ComposedEmailType.STANDALONE_DRAFT
          )
      )
      .addWidget(
        CardService.newTextParagraph().setText(
          'Don\'t know the email? The lookup searches the web for the company\'s <b>published</b> contact email and only offers it if it is verified on the company\'s own site. It needs your own Gemini API key — set it on the add-on home card first.'
        )
      )
      .addWidget(
        CardService.newTextButton()
          .setText('Find Contact Email')
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('handleFindCompanyEmailClick')
              .setParameters({
                senderName: senderName,
                returnAddress: displayReturnAddress,
                messageId: String((params && params.messageId) || '')
              })
          )
      );

    card.addSection(customEmailSection);
  }

  card.addSection(
    CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(
        '<i>Timing note: Direct requests and registry removals typically take several weeks (catalogs up to 90 days) due to pre-printed mail runs. ' +
        'If you are an active customer of this company, you must opt out with them directly.</i>'
      )
    )
  );

  return card.build();
}

/* ==========================================================================
 * ACTION HANDLERS
 * ========================================================================== */

function handleOptOutClick(e) {
  const params = (e && e.parameters) || {};
  const profile = getUserProfile_();

  const nextCard = (!profile.name || !profile.address)
    ? buildAddressFormCard_(params)
    : buildSenderOptOutCard_(params);

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(nextCard))
    .build();
}

/**
 * Handler for the unnamed-scan company-name form: takes the name the user
 * typed and rebuilds the opt-out card with it, so the draft greeting and
 * the contact lookup use a real company name.
 *
 * @param {Object} e Apps Script event object.
 * @return {CardService.ActionResponse}
 */
function handleSetSenderNameAndContinue(e) {
  const formInput = (e && e.formInput) || {};
  const params = (e && e.parameters) || {};
  const name = normalizeWhitespace_(formInput.companyName || '');

  if (!name) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Enter the company name as printed on the envelope.')
      )
      .build();
  }

  const nextParams = {
    senderName: name,
    hasExplicitSender: 'true',
    senderFromOcr: 'false',
    returnAddress: String(params.returnAddress || ''),
    isJunk: String(params.isJunk || 'false'),
    isCurrentResident: String(params.isCurrentResident || 'false'),
    isRealScan: String(params.isRealScan || 'false'),
    messageId: String(params.messageId || ''),
    scanFilename: String(params.scanFilename || '')
  };

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildSenderOptOutCard_(nextParams)))
    .build();
}

function handleSaveAddressAndContinue(e) {
  const formInput = (e && e.formInput) || {};
  const params = (e && e.parameters) || {};
  const name = normalizeWhitespace_(formInput.userName || '');
  const address = String(formInput.userAddress || '').trim();

  if (!name || !address) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Please enter both your name and mailing address.')
      )
      .build();
  }

  saveUserProfile_(name, address);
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
  const name = normalizeWhitespace_(formInput.userName || '');
  const address = String(formInput.userAddress || '').trim();

  if (!name || !address) {
    return CardService.newActionResponseBuilder()
      .setNotification(
        CardService.newNotification().setText('Please enter both your name and mailing address.')
      )
      .build();
  }

  saveUserProfile_(name, address);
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
 * TEMPLATES, DIRECTORY & STORAGE HELPERS
 * ========================================================================== */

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
    userName,
    userAddress,
    '',
    'I understand it may take several weeks for mailings already in production to stop. Please confirm receipt of this opt-out request.',
    '',
    'Thank you,',
    userName
  ].join('\n');
}

/**
 * Short aliases that are also generic English words: they appear inside
 * other companies' names ("Save the Children", "Giant Eagle", "Spectrum
 * Health", "Ana Lopez"), so they only match when the whole sender name
 * equals the alias. Longer or distinctive aliases keep word-boundary
 * matching.
 */
const SHORT_GENERIC_ALIASES = ['save', 'giant', 'spectrum', 'ana'];

/**
 * Matches a name (or free text) against the known-sender directory.
 * With `forOcrText` true, only the entries' distinctive `ocrAliases` are
 * used: OCR text is free-form envelope copy, so a generic alias like
 * 'save', 'giant', or 'ana' would match unrelated text ("SAVE 20%
 * today", "Giant savings inside", "Ana Lopez"). Against a digest sender
 * name — a short name, not free text — the full `aliases` list is used,
 * except the short generic aliases above, which only match when the
 * whole sender name equals the alias.
 * Aliases are normalized the same way as the input, so 'save.com'
 * matches "SAVE.COM" in OCR text.
 *
 * @param {string} senderName
 * @param {boolean} forOcrText
 * @return {Object|null}
 */
function lookupKnownSender_(senderName, forOcrText) {
  const key = normalizeSenderKey_(senderName);
  if (!key) return null;

  const paddedKey = ' ' + key + ' ';
  for (let i = 0; i < KNOWN_SENDER_DIRECTORY.length; i++) {
    const entry = KNOWN_SENDER_DIRECTORY[i];
    const aliases = forOcrText ? (entry.ocrAliases || []) : entry.aliases;
    for (let j = 0; j < aliases.length; j++) {
      const aliasKey = normalizeSenderKey_(aliases[j]);
      // A short generic alias only matches the whole sender name:
      // 'save' must not match "Save the Children", 'giant' must not
      // match "Giant Eagle", 'spectrum' must not match "Spectrum
      // Health", 'ana' must not match "Ana Lopez".
      if (SHORT_GENERIC_ALIASES.indexOf(aliasKey) !== -1) {
        if (key === aliasKey) return entry;
        continue;
      }
      // Match other aliases on word boundaries: an alias must not match
      // inside a longer word.
      if (paddedKey.indexOf(' ' + aliasKey + ' ') !== -1) {
        return entry;
      }
    }
  }
  return null;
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
    '<div class="packages">',
    '  <p>Shipper: <span id="pra-shipper-name-id">USPS Ground Advantage</span></p>',
    '  <p>Tracking: <span id="pra-tracking-number-id">9400111899223344556677</span></p>',
    '</div>',
    '</body></html>'
  ].join('\n');
}
