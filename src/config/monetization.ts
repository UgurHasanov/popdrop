const POLAR_ORGANIZATION_ID = 'd23ddc3f-cc11-40c2-9816-d242e0af27e3';

export const MONETIZATION_CONFIG = {
  proPriceLabel: '$10 Lifetime',
  checkoutUrl: 'https://buy.polar.sh/polar_cl_HqM7UkcFmfjvVBGtDUv6hn8h6WtdjJIZ4Im6f0N9MT7',
  tipUrl: '',
  enableProGate: true,
  enableTipButton: false,
  enableSponsorSlot: true,
  freeLimits: {
    maxBatchFiles: 3,
    maxCustomRecipes: 3,
  },
  sponsor: {
    badge: 'Sponsor',
    text: 'Advertise here \u2022 100% privacy-first audience',
    url: 'mailto:hasanovugur100@gmail.com?subject=PopDrop%20Sponsorship',
  },
} as const;

const LICENSE_STORAGE_KEY = 'popdrop-pro-license';
export const DEMO_PRO_KEY = '';

export interface ProLicenseState {
  active: boolean;
  key: string;
  activatedAt: number;
  mode: 'demo' | 'lemonsqueezy' | 'polar';
  activationId?: string;
}

export function getStoredProLicense(): ProLicenseState | null {
  try {
    const raw = localStorage.getItem(LICENSE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProLicenseState;
    return parsed?.active && parsed.mode === 'polar' ? parsed : null;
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
  const key = rawKey.trim();
  if (!key) {
    return { ok: false, error: 'Please enter a license key.' };
  }

  try {
    const resp = await fetch('https://api.polar.sh/v1/customer-portal/license-keys/activate', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        key,
        organization_id: POLAR_ORGANIZATION_ID,
        label: 'PopDrop Web',
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      id?: string;
      detail?: unknown;
      error?: string;
      error_description?: string;
    };
    if (resp.ok && data.id) {
      const license: ProLicenseState = {
        active: true,
        key,
        activatedAt: Date.now(),
        mode: 'polar',
        activationId: data.id,
      };
      localStorage.setItem(LICENSE_STORAGE_KEY, JSON.stringify(license));
      return { ok: true, license };
    }
    const errorMessage =
      typeof data.detail === 'string'
        ? data.detail
        : data.error_description ||
          data.error ||
          'Invalid license key or activation limit reached.';
    return { ok: false, error: errorMessage };
  } catch {
    return {
      ok: false,
      error: 'Could not reach the license activation server. Please try again.',
    };
  }
}