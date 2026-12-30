export type QrPayloadType = 'url' | 'wifi' | 'vcard' | 'mailto' | 'tel' | 'sms' | 'text' | 'unsafe';

export interface ParsedWifi {
  ssid: string;
  password: string;
  security: string;
  hidden: boolean;
}

export interface ParsedVCard {
  fullName?: string;
  org?: string;
  tel?: string;
  email?: string;
  url?: string;
}

export interface ParsedQrPayload {
  raw: string;
  type: QrPayloadType;
  label: string;
  safeUrl?: string; // Only set for verified http: / https: URLs
  unsafeScheme?: string;
  wifi?: ParsedWifi;
  vcard?: ParsedVCard;
  mailto?: { address: string; subject?: string };
  tel?: string;
  sms?: { number: string; body?: string };
}

const DANGEROUS_SCHEME_RE = /^(javascript|data|vbscript|file|blob|about|chrome|chrome-extension|ms-appx|ftp):/i;

function unescapeWifiValue(v: string): string {
  return v.replace(/\\([\\;,:"])/g, '$1');
}

export function parseSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function parseQrPayload(rawText: string): ParsedQrPayload {
  const raw = rawText.trim();

  // Check explicitly dangerous schemes first — never clickable!
  const schemeMatch = raw.match(DANGEROUS_SCHEME_RE);
  if (schemeMatch) {
    return {
      raw,
      type: 'unsafe',
      label: `Blocked Scheme (${schemeMatch[1].toLowerCase()}:)`,
      unsafeScheme: schemeMatch[1].toLowerCase(),
    };
  }

  // Safe HTTP/HTTPS URL
  const safeUrl = parseSafeHttpUrl(raw);
  if (safeUrl) {
    return {
      raw,
      type: 'url',
      label: 'Web Link',
      safeUrl,
    };
  }

  // Wi-Fi payload: WIFI:T:WPA;S:MyNet;P:secret;H:false;;
  if (/^WIFI:/i.test(raw)) {
    const body = raw.slice(5);
    const getField = (key: string): string => {
      const m = body.match(new RegExp(`(?:^|;)${key}:((?:\\\\.|[^;])*)`, 'i'));
      return m ? unescapeWifiValue(m[1]) : '';
    };
    return {
      raw,
      type: 'wifi',
      label: 'Wi-Fi Network',
      wifi: {
        ssid: getField('S'),
        password: getField('P'),
        security: getField('T') || 'nopass',
        hidden: getField('H').toLowerCase() === 'true',
      },
    };
  }

  // vCard payload
  if (/^BEGIN:VCARD/i.test(raw)) {
    const getLine = (key: string): string | undefined => {
      const m = raw.match(new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'im'));
      return m ? m[1].trim() : undefined;
    };
    return {
      raw,
      type: 'vcard',
      label: 'Contact (vCard)',
      vcard: {
        fullName: getLine('FN'),
        org: getLine('ORG'),
        tel: getLine('TEL'),
        email: getLine('EMAIL'),
        url: getLine('URL'),
      },
    };
  }

  // mailto:
  if (/^mailto:/i.test(raw)) {
    try {
      const u = new URL(raw);
      return {
        raw,
        type: 'mailto',
        label: 'Email Address',
        mailto: {
          address: decodeURIComponent(u.pathname || ''),
          subject: u.searchParams.get('subject') || undefined,
        },
      };
    } catch {
      return {
        raw,
        type: 'mailto',
        label: 'Email Address',
        mailto: { address: raw.slice(7).split('?')[0] },
      };
    }
  }

  // tel:
  if (/^tel:/i.test(raw)) {
    return {
      raw,
      type: 'tel',
      label: 'Phone Number',
      tel: raw.slice(4).trim(),
    };
  }

  // SMSTO:number:body or sms:number?body=...
  if (/^SMSTO:/i.test(raw)) {
    const rest = raw.slice(6);
    const sep = rest.indexOf(':');
    return {
      raw,
      type: 'sms',
      label: 'SMS Message',
      sms: {
        number: sep >= 0 ? rest.slice(0, sep) : rest,
        body: sep >= 0 ? rest.slice(sep + 1) : undefined,
      },
    };
  }
  if (/^sms:/i.test(raw)) {
    const rest = raw.slice(4);
    const [num, q] = rest.split('?');
    const params = new URLSearchParams(q || '');
    return {
      raw,
      type: 'sms',
      label: 'SMS Message',
      sms: { number: num, body: params.get('body') || undefined },
    };
  }

  // Catch any other unknown URI scheme (e.g. intent:, customapp:) — treat as plain text, warn if suspicious
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:/i.test(raw)) {
    const colon = raw.indexOf(':');
    const scheme = raw.slice(0, colon).toLowerCase();
    return {
      raw,
      type: 'unsafe',
      label: `Non-HTTP Scheme (${scheme}:)`,
      unsafeScheme: scheme,
    };
  }

  return {
    raw,
    type: 'text',
    label: 'Plain Text',
  };
}
