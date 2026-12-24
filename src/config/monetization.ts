export const MONETIZATION_CONFIG = {
  proPriceLabel: '$10 Lifetime',
  checkoutUrl: 'https://popdrop.lemonsqueezy.com/checkout/buy/popdrop-pro',
  tipUrl: 'https://buymeacoffee.com/popdrop',
  enableProGate: true,
  enableTipButton: true,
  enableSponsorSlot: true,
  freeLimits: {
    maxBatchFiles: 3,
    maxCustomRecipes: 3,
  },
  sponsor: {
    badge: 'Sponsor',
    text: 'Advertise here • 100% privacy-first audience',
    url: 'mailto:sponsors@popdrop.app?subject=PopDrop%20Sponsorship',
  },
} as const;

const LICENSE_STORAGE_KEY = 'popdrop-pro-license';
export const DEMO_PRO_KEY = 'POPDROP-PRO-DEMO';

export interface ProLicenseState {
  active: boolean;
  key: string;
  activatedAt: number;
  mode: 'demo' | 'lemonsqueezy';
}

export function getStoredProLicense(): ProLicenseState | null {
  try {
    const raw = localStorage.getItem(LICENSE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProLicenseState;
    return parsed?.active ? parsed : null;
  } catch {
    return null;
  }
}

export function clearProLicense(): void {
  try {
    localStorage.removeItem(LICENSE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function activateProLicense(rawKey: string): Promise<{
  ok: boolean;
  license?: ProLicenseState;
  error?: string;
}> {
  const key = rawKey.trim().toUpperCase();
  if (!key) {
    return { ok: false, error: 'Please enter a license key.' };
  }

  if (key === DEMO_PRO_KEY) {
    const license: ProLicenseState = {
      active: true,
      key,
      activatedAt: Date.now(),
      mode: 'demo',
    };
    localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(license));
    return { ok: true, license };
  }

  try {
    const resp = await fetch('https://api.lemonsqueezy.com/v1/licenses/activate', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        license_key: rawKey.trim(),
        instance_name: 'PopDrop Web',
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && (data.activated || data.valid)) {
      const license: ProLicenseState = {
        active: true,
        key: rawKey.trim(),
        activatedAt: Date.now(),
        mode: 'lemonsqueezy',
      };
      localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(license));
      return { ok: true, license };
    }
    return {
      ok: false,
      error: data.error || 'Invalid or already used license key.',
    };
  } catch {
    return {
      ok: false,
      error: 'Could not reach Lemon Squeezy activation server. Try POPDROP-PRO-DEMO for local testing.',
    };
  }
}
