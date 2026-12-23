import type { AirQualityBundle, RfModel } from '../types/airQuality';

const BUNDLE_RELATIVE_PATH = 'data/air_quality_bundle.json';
const RF_MODEL_RELATIVE_PATH = 'data/rf_model.json';

let bundlePromise: Promise<AirQualityBundle> | null = null;
let rfModelPromise: Promise<RfModel> | null = null;
let cachedRfModel: RfModel | null = null;
let rfModelLoaded = false;

export function buildDataUrl(
  relativePath: string,
  baseUrl: string = import.meta.env.BASE_URL,
): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const normalizedPath = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedPath}`;
}

async function fetchJson<T>(relativePath: string): Promise<T> {
  const url = buildDataUrl(relativePath);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to load ${relativePath} (${response.status} ${response.statusText})`,
    );
  }
  return (await response.json()) as T;
}

export function loadAirQualityBundle(): Promise<AirQualityBundle> {
  if (!bundlePromise) {
    bundlePromise = fetchJson<AirQualityBundle>(BUNDLE_RELATIVE_PATH).catch(
      (error: unknown) => {
        bundlePromise = null;
        throw error;
      },
    );
  }
  return bundlePromise;
}

export function loadRfModel(): Promise<RfModel> {
  if (!rfModelPromise) {
    rfModelPromise = fetchJson<RfModel>(RF_MODEL_RELATIVE_PATH)
      .then((model) => {
        cachedRfModel = model;
        rfModelLoaded = true;
        return model;
      })
      .catch((error: unknown) => {
        rfModelPromise = null;
        cachedRfModel = null;
        rfModelLoaded = false;
        throw error;
      });
  }
  return rfModelPromise;
}

export function getCachedRfModel(): RfModel | null {
  return cachedRfModel;
}

export function isRfModelLoaded(): boolean {
  return rfModelLoaded;
}

export function clearDataCache(): void {
  bundlePromise = null;
  rfModelPromise = null;
  cachedRfModel = null;
  rfModelLoaded = false;
}
