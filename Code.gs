/**
 * Digest Unsubscriber — Google Workspace Gmail Add-on (CardService)
 *
 * Helps users opt out from the senders of physical mail shown inside
 * USPS Informed Delivery daily digest emails. Never offers to unsubscribe
 * from USPS Informed Delivery itself.
 *
 * No external servers, no third-party APIs. Optional on-tap scan OCR
 * uses Google Drive inside your own account (see ocrScanImage_).
 */

const PROP_KEYS = {
  USER_NAME: 'DU_USER_NAME',
  USER_ADDRESS: 'DU_USER_ADDRESS',
  HANDLED_SENDERS: 'DU_HANDLED_SENDERS'
};

/**
 * Three major suppression/opt-out registries.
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
  }
];

/**
 * Built-in directory of known opt-out contacts, starting with the registries
 * and common verified national mailers. Entries with `email` allow drafting an
 * opt-out email directly; entries with only `webUrl`/`mailingAddress` fall back
 * to showing the address, web opt-out link, and printable opt-out letter.
 */
const KNOWN_SENDER_DIRECTORY = [
  {
    aliases: ['optoutprescreen', 'opt out prescreen'],
    displayName: 'OptOutPrescreen (Credit Bureaus)',
    email: '',
    webUrl: 'https://www.optoutprescreen.com/',
    mailingAddress: 'OptOutPrescreen.com\nPhone: 1-888-567-8688 (5-year online/phone; permanent via signed mail-in form)',
    notes: 'Covers prescreened credit and insurance offers from Equifax, Experian, Innovis, and TransUnion.'
  },
  {
    aliases: ['dmachoice', 'dma choice', 'ana', 'association of national advertisers'],
    displayName: 'DMAchoice (Association of National Advertisers)',
    email: '',
    webUrl: 'https://www.dmachoice.org/',
    mailingAddress: 'DMAchoice\nConsumer Preferences\nP.O. Box 900\nCos Cob, CT 06807',
    notes: 'Register at DMAchoice.org (10 years, nominal fee) or mail the form to the address above. Do NOT email opt-outs: ethics@ana.net is the ANA ethics-complaints inbox, not a registration channel.'
  },
  {
    aliases: ['catalogchoice', 'catalog choice', 'story of stuff'],
    displayName: 'CatalogChoice',
    email: '',
    webUrl: 'https://www.catalogchoice.org/',
    mailingAddress: 'CatalogChoice\nc/o The Story of Stuff Project\n1442 Walnut St, #272\nBerkeley, CA 94709',
    notes: 'Submit per-catalog opt-outs free at CatalogChoice.org.'
  },
  {
    aliases: ['aarp'],
    displayName: 'AARP',
    email: 'member@aarp.org',
    webUrl: 'https://www.aarp.org/',
    mailingAddress: 'AARP Membership Center\n3200 E. Carson St.\nLakewood, CA 90712',
    notes: 'Include your full name and mailing address exactly as printed. Allow 4–6 weeks.'
  },
  {
    aliases: ['uline'],
    displayName: 'Uline',
    email: 'customer.service@uline.com',
    webUrl: 'https://www.uline.com/Help/Catalog',
    mailingAddress: 'Uline\n12575 Uline Dr.\nPleasant Prairie, WI 53158',
    notes: 'Email customer.service@uline.com or use uline.com/Help/Catalog. Allow 6–8 weeks.'
  },
  {
    aliases: ['valpak'],
    displayName: 'Valpak',
    email: '',
    webUrl: 'https://www.valpak.com/remove-address',
    mailingAddress: 'Valpak Coupons Mailing List Opt-Out\n8605 Largo Lakes Dr.\nLargo, FL 33773',
    notes: 'Valpak uses a web removal form (valpak.com/remove-address) or phone (1-800-237-6266). Note: Current Resident mail cannot always be opted out.'
  },
  {
    aliases: ['save', 'save.com', 'valassis', 'retailmenot everyday', 'redplum'],
    displayName: 'Save / Valassis (formerly RetailMeNot Everyday / RedPlum)',
    email: '',
    webUrl: 'https://www.save.com/delivery-options',
    mailingAddress: 'Valassis Direct Mail / Save.com Opt-Out\n19975 Victor Parkway\nLivonia, MI 48152',
    notes: 'Use save.com/delivery-options or call 1-800-345-8048. Allow up to 6 weeks; the opt-out lasts 5 years, then must be renewed. (The old /mailing/delivery-options URL is dead.)'
  },
  {
    aliases: ['spectrum', 'charter communications'],
    displayName: 'Spectrum (Charter Communications)',
    email: '',
    webUrl: 'https://www.spectrum.com/policies/your-privacy-rights-opt-out.html',
    mailingAddress: 'Charter Communications / Spectrum Privacy Opt-Out\n400 Washington Blvd.\nStamford, CT 06902',
    notes: 'Use Spectrum’s Do Not Mail privacy form or call 1-833-845-3726. Allow up to 60 days.'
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
 * DIGEST PARSING & TEST MODE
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
 * @return {string} OCR text, or '' if conversion produced nothing.
 */
function ocrScanImage_(imageBlob) {
  if (!imageBlob) return '';
  var created = null;
  try {
    created = Drive.Files.create(
      { name: 'digest-unsubscriber-ocr', mimeType: 'application/vnd.google-apps.document' },
      imageBlob,
      { ocrLanguage: 'en', fields: 'id' }
    );
    if (!created || !created.id) return '';
    return Drive.Files.export(created.id, 'text/plain').getDataAsString();
  } catch (err) {
    Logger.log('OCR failed: ' + err);
    return '';
  } finally {
    if (created && created.id) {
      try { Drive.Files.remove(created.id); } catch (e) { /* temp Doc already gone */ }
    }
  }
}

/**
 * Finds one scan attachment in the open digest by filename and OCRs it.
 * Result is cached in UserProperties keyed by message + filename, so a
 * second tap / reopen does not re-run the (slow) conversion.
 *
 * @param {string} messageId
 * @param {string} scanFilename e.g. "2119620060-036.jpg"
 * @return {{text: string, returnAddress: string, fromCache: boolean}}
 */
function ocrScanByFilename_(messageId, scanFilename) {
  var cacheKey = 'DU_OCR_' + messageId + '_' + String(scanFilename || '').toLowerCase();
  var props = PropertiesService.getUserProperties();
  var cached = props.getProperty(cacheKey);
  if (cached) {
    try {
      var parsed = JSON.parse(cached);
      parsed.fromCache = true;
      return parsed;
    } catch (err) { /* fall through and re-run */ }
  }

  var result = { text: '', returnAddress: '', fromCache: false };
  var message = GmailApp.getMessageById(messageId);
  var attachments = message.getAttachments({ includeInlineImages: true, includeAttachments: true }) || [];
  for (var i = 0; i < attachments.length; i++) {
    if (String(attachments[i].getName() || '').toLowerCase() === String(scanFilename || '').toLowerCase()) {
      result.text = ocrScanImage_(attachments[i].getBlob());
      break;
    }
  }
  // Reuse the parser's own address pattern on the OCR text.
  result.returnAddress = extractReturnAddress_('', result.text);
  props.setProperty(cacheKey, JSON.stringify({ text: result.text, returnAddress: result.returnAddress }));
  return result;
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
  var result = ocrScanByFilename_(params.messageId, params.scanFilename);
  var text = result.text
    ? 'OCR text from ' + params.scanFilename + ':\n\n' + result.text +
      (result.returnAddress ? '\n\nAddress found: ' + result.returnAddress
                            : '\n\nNo address pattern found — check the text above.')
    : 'OCR returned no text for this scan. The image may be too dark, angled, or low-resolution.';
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Scan OCR: ' + (params.senderName || 'Envelope')))
    .addSection(CardService.newCardSection().addWidget(
      CardService.newTextParagraph().setText(escapeHtml_(text).replace(/\n/g, '<br>'))
    ))
    .build();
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

  addRegistriesSection_(card);

  card.addSection(
    CardService.newCardSection().addWidget(
      CardService.newTextButton()
        .setText('Test Mode (Paste Digest HTML)')
        .setOnClickAction(CardService.newAction().setFunctionName('handleOpenTestMode'))
    )
  );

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
        'Opt-outs work through the three national registries below or by contacting each sender directly. ' +
        'Registry requests take weeks to take effect, catalog opt-outs take up to 90 days, and mail from a company you already do business with must go to that company directly.'
      )
    );
  card.addSection(realitySection);

  // Mailpieces section
  const mailSection = CardService.newCardSection()
    .setHeader('Mailpieces (' + digestData.mailpieces.length + ')');

  if (digestData.mailpieces.length === 0) {
    mailSection.addWidget(
      CardService.newTextParagraph().setText('No mailpiece blocks were detected in this digest.')
    );
  } else {
    const handledMap = getHandledSendersMap_();

    for (let i = 0; i < digestData.mailpieces.length; i++) {
      const piece = digestData.mailpieces[i];
      const senderKey = normalizeSenderKey_(piece.senderName);
      const isHandled = Boolean(handledMap[senderKey]);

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

      // Handled vs action buttons
      if (isHandled) {
        mailSection.addWidget(
          CardService.newDecoratedText()
            .setText('<i>Handled — already get this digitally</i>')
            .setButton(
              CardService.newTextButton()
                .setText('Undo')
                .setOnClickAction(
                  CardService.newAction()
                    .setFunctionName('handleUndoDigital')
                    .setParameters({
                      senderName: String(piece.senderName),
                      messageId: String(messageMeta.messageId || '')
                    })
                )
            )
        );
      } else {
        const optOutParams = {
          senderName: String(piece.senderName),
          returnAddress: String(piece.returnAddress || ''),
          isJunk: piece.isJunk ? 'true' : 'false',
          isCurrentResident: piece.isCurrentResident ? 'true' : 'false',
          isRealScan: piece.isRealScan ? 'true' : 'false',
          messageId: String(messageMeta.messageId || '')
        };

        const btnSet = CardService.newButtonSet()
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
          .addButton(
            CardService.newTextButton()
              .setText('Already get this digitally')
              .setOnClickAction(
                CardService.newAction()
                  .setFunctionName('handleMarkDigital')
                  .setParameters({
                    senderName: String(piece.senderName),
                    messageId: String(messageMeta.messageId || '')
                  })
              )
          );

        mailSection.addWidget(btnSet);
      }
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

  // Registries section
  addRegistriesSection_(card);

  // Profile & Test Mode footer section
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
    CardService.newButtonSet()
      .addButton(
        CardService.newTextButton()
          .setText(profile.name ? 'Edit Name & Address' : 'Set Name & Address')
          .setOnClickAction(
            CardService.newAction()
              .setFunctionName('handleOpenEditProfile')
              .setParameters({ messageId: String(messageMeta.messageId || '') })
          )
      )
      .addButton(
        CardService.newTextButton()
          .setText('Test Mode')
          .setOnClickAction(CardService.newAction().setFunctionName('handleOpenTestMode'))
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
      'Because there is no federal do-not-mail list, registering with these three services does most of the heavy lifting. ' +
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
  const continueToOptOut = Boolean(params && params.senderName);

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
        'It is stored privately in your Google Apps Script UserProperties (never sent to any external server) and reused for future opt-out drafts and letters.'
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
              returnAddress: String(params.returnAddress || ''),
              isJunk: String(params.isJunk || 'false'),
              isCurrentResident: String(params.isCurrentResident || 'false'),
              isRealScan: String(params.isRealScan || 'false'),
              messageId: String(params.messageId || '')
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
 * Builds the per-sender opt-out card:
 * - When a known email contact exists: lets user create a Gmail draft (never sent silently).
 * - When no email contact exists: shows the return address (from envelope/directory)
 *   and provides a printable opt-out letter (plus option to save as a draft or use a custom email).
 *
 * @param {Object} params
 * @return {CardService.Card}
 */
function buildSenderOptOutCard_(params) {
  const profile = getUserProfile_();
  const senderName = params.senderName || 'Sender';
  const known = lookupKnownSender_(senderName);
  const envelopeReturnAddress = params.returnAddress || '';
  const displayReturnAddress = envelopeReturnAddress || (known ? known.mailingAddress : '');

  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Opt Out: ' + senderName)
        .setSubtitle(known && known.email ? 'Known email opt-out contact' : 'Direct mail / web opt-out')
    );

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
      .setHeader('No Known Email Contact — Use Return Address & Letter');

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

    const letterText = buildPrintableLetterText_(
      senderName,
      displayReturnAddress,
      profile.name,
      profile.address
    );

    mailSection.addWidget(
      CardService.newTextParagraph().setText(
        '<b>Printable Opt-Out Letter</b> (copy & print, or save as a draft in Gmail to print directly):'
      )
    );

    mailSection.addWidget(
      CardService.newTextInput()
        .setFieldName('printableLetterText')
        .setTitle('Printable Letter Text')
        .setMultiline(true)
        .setValue(letterText)
    );

    mailSection.addWidget(
      CardService.newTextButton()
        .setText('Open Printable Letter in Gmail Draft')
        .setComposeAction(
          CardService.newAction()
            .setFunctionName('handleCreatePrintableLetterDraft')
            .setParameters({
              senderName: senderName,
              returnAddress: displayReturnAddress,
              userName: profile.name,
              userAddress: profile.address
            }),
          CardService.ComposedEmailType.STANDALONE_DRAFT
        )
    );

    card.addSection(mailSection);

    const customEmailSection = CardService.newCardSection()
      .setHeader('Found an Email on the Envelope?')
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

/**
 * Builds the Test Mode card where sample digest HTML can be pasted and parsed locally.
 *
 * @param {string=} sampleHtml
 * @param {Object=} parsedResult
 * @return {CardService.Card}
 */
function buildTestModeCard_(sampleHtml, parsedResult) {
  const card = CardService.newCardBuilder()
    .setHeader(
      CardService.newCardHeader()
        .setTitle('Test Mode — HTML Parser')
        .setSubtitle('Verify parsing locally without sending anything')
    );

  const inputSection = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        'Paste raw USPS Informed Delivery digest HTML below (or load the built-in sample) to verify mailpiece, scan/campaign, junk, and package parsing.'
      )
    )
    .addWidget(
      CardService.newTextInput()
        .setFieldName('sampleDigestHtml')
        .setTitle('Sample Digest HTML')
        .setMultiline(true)
        .setValue(sampleHtml || '')
    )
    .addWidget(
      CardService.newButtonSet()
        .addButton(
          CardService.newTextButton()
            .setText('Parse Sample HTML')
            .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
            .setOnClickAction(CardService.newAction().setFunctionName('handleRunTestModeParse'))
        )
        .addButton(
          CardService.newTextButton()
            .setText('Load Built-In Sample')
            .setOnClickAction(CardService.newAction().setFunctionName('handleLoadBuiltInSample'))
        )
    );

  card.addSection(inputSection);

  if (parsedResult) {
    const outSection = CardService.newCardSection()
      .setHeader('Parsed Output')
      .addWidget(
        CardService.newTextParagraph().setText(
          '<b>Counts:</b> ' + parsedResult.counts.mailpieces + ' mailpieces, ' +
          parsedResult.counts.packages + ' packages<br>' +
          '<b>Dropped Campaign Art:</b> ' +
          escapeHtml_(parsedResult.droppedCampaignImages.join(', ') || 'None')
        )
      );

    for (let i = 0; i < parsedResult.mailpieces.length; i++) {
      const p = parsedResult.mailpieces[i];
      outSection.addWidget(
        CardService.newDecoratedText()
          .setTopLabel((p.isRealScan ? 'REAL SCAN' : 'CAMPAIGN') + (p.isJunk ? ' • JUNK' : ''))
          .setText(escapeHtml_(p.senderName) + (p.scanFilename ? ' [' + escapeHtml_(p.scanFilename) + ']' : ''))
          .setBottomLabel(p.junkReasons.length ? escapeHtml_(p.junkReasons.join('; ')) : '')
          .setWrapText(true)
      );
    }

    for (let j = 0; j < parsedResult.packages.length; j++) {
      const pkg = parsedResult.packages[j];
      outSection.addWidget(
        CardService.newDecoratedText()
          .setTopLabel('PACKAGE: ' + escapeHtml_(pkg.shipper))
          .setText(escapeHtml_(pkg.trackingNumber))
          .setWrapText(true)
      );
    }

    card.addSection(outSection);
  }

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
  if (accessToken) {
    GmailApp.setCurrentMessageAccessToken(accessToken);
  }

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

function handleCreatePrintableLetterDraft(e) {
  const accessToken = getGmailAccessToken_(e);
  if (accessToken) {
    GmailApp.setCurrentMessageAccessToken(accessToken);
  }

  const params = (e && e.parameters) || {};
  const formInput = (e && e.formInput) || {};
  const senderName = params.senderName || 'Sender';
  const returnAddress = params.returnAddress || '';
  const userName = params.userName || getUserProfile_().name || '';
  const userAddress = params.userAddress || getUserProfile_().address || '';

  const body = String(
    formInput.printableLetterText ||
    buildPrintableLetterText_(senderName, returnAddress, userName, userAddress)
  );
  const subject = 'Printable Mail Opt-Out Letter — ' + senderName;

  const draft = GmailApp.createDraft('', subject, body);
  return CardService.newComposeActionResponseBuilder()
    .setGmailDraft(draft)
    .build();
}

function handleMarkDigital(e) {
  const params = (e && e.parameters) || {};
  const senderName = params.senderName || '';
  if (senderName) {
    setSenderHandled_(senderName, true);
  }

  const refreshed = rebuildRootCardFromContext_(e, params.messageId);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(refreshed))
    .setNotification(
      CardService.newNotification().setText('Marked "' + senderName + '" as handled digitally.')
    )
    .build();
}

function handleUndoDigital(e) {
  const params = (e && e.parameters) || {};
  const senderName = params.senderName || '';
  if (senderName) {
    setSenderHandled_(senderName, false);
  }

  const refreshed = rebuildRootCardFromContext_(e, params.messageId);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(refreshed))
    .setNotification(
      CardService.newNotification().setText('Restored "' + senderName + '" to active list.')
    )
    .build();
}

function handleOpenTestMode(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildTestModeCard_('', null)))
    .build();
}

function handleLoadBuiltInSample(e) {
  const sampleHtml = getSampleDigestHtml_();
  const parsed = testParseDigestHtml(sampleHtml);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildTestModeCard_(sampleHtml, parsed)))
    .build();
}

function handleRunTestModeParse(e) {
  const formInput = (e && e.formInput) || {};
  const sampleHtml = String(formInput.sampleDigestHtml || '');
  if (!sampleHtml.trim()) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Paste sample digest HTML first, or click Load Built-In Sample.'))
      .build();
  }

  const parsed = testParseDigestHtml(sampleHtml);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildTestModeCard_(sampleHtml, parsed)))
    .build();
}

/* ==========================================================================
 * TEMPLATES, DIRECTORY & STORAGE HELPERS
 * ========================================================================== */

function buildOptOutEmailBody_(senderName, userName, userAddress) {
  return [
    'Hello ' + senderName + ' Privacy / Customer Care Team,',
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

function buildPrintableLetterText_(senderName, returnAddress, userName, userAddress) {
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'America/New_York', 'MMMM d, yyyy');
  const toBlock = returnAddress
    ? senderName + '\n' + returnAddress
    : senderName + '\n[Insert Return Address Printed on Envelope]';

  return [
    today,
    '',
    'From:',
    userName,
    userAddress,
    '',
    'To:',
    toBlock,
    '',
    'Subject: Request to Remove Name and Address from Direct Mail Marketing Lists',
    '',
    'To Whom It May Concern,',
    '',
    'I am writing to request that you permanently remove my name and mailing address shown above from all marketing, catalog, and promotional mailing lists maintained by ' + senderName + ', and refrain from renting, selling, or sharing my address for third-party mailings.',
    '',
    'I understand it may take several weeks (up to 90 days for catalogs) for mailings already in production to cease.',
    '',
    'Sincerely,',
    '',
    userName
  ].join('\n');
}

function lookupKnownSender_(senderName) {
  const key = normalizeSenderKey_(senderName);
  if (!key) return null;

  for (let i = 0; i < KNOWN_SENDER_DIRECTORY.length; i++) {
    const entry = KNOWN_SENDER_DIRECTORY[i];
    for (let j = 0; j < entry.aliases.length; j++) {
      // Match aliases on word boundaries: a bare 'ana' must not match 'banner',
      // and 'save' must not match 'save the children'.
      const paddedKey = ' ' + key + ' ';
      if (paddedKey.indexOf(' ' + entry.aliases[j] + ' ') !== -1) {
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

function getHandledSendersMap_() {
  const raw = PropertiesService.getUserProperties().getProperty(PROP_KEYS.HANDLED_SENDERS);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function setSenderHandled_(senderName, isHandled) {
  const map = getHandledSendersMap_();
  const key = normalizeSenderKey_(senderName);
  if (!key) return;
  if (isHandled) {
    map[key] = true;
  } else {
    delete map[key];
  }
  PropertiesService.getUserProperties().setProperty(PROP_KEYS.HANDLED_SENDERS, JSON.stringify(map));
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
 * Built-in realistic USPS Informed Delivery digest HTML fixture for Test Mode.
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
