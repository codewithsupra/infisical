import { KeyStorePrefixes, KeyStoreTtls, TKeyStoreFactory } from "@app/keystore/keystore";
import { withCache } from "@app/lib/cache/with-cache";
import { logger } from "@app/lib/logger";

import { TEntitlementsResponse, TLicenseClientBackend } from "./license-client-types";

type TEntitlementResolverDep = {
  keyStore: Pick<TKeyStoreFactory, "getItem" | "setItemWithExpiry" | "deleteItem">;
  backend: Pick<TLicenseClientBackend, "fetchEntitlements">;
};

export type TEntitlementResolver = ReturnType<typeof entitlementResolverFactory>;

export const entitlementResolverFactory = ({ keyStore, backend }: TEntitlementResolverDep) => {
  // Returns null on total failure so the caller falls back to the feature's declared fallback.
  const getEntitlements = async (orgId: string): Promise<TEntitlementsResponse | null> => {
    try {
      return await withCache({
        keyStore,
        key: KeyStorePrefixes.LicenseEntitlements(orgId),
        ttlSeconds: KeyStoreTtls.LicenseEntitlementsInSeconds,
        fetcher: () => backend.fetchEntitlements(orgId)
      });
    } catch (error) {
      logger.error(error, `license-client: failed to resolve entitlements [orgId=${orgId}]`);
      return null;
    }
  };

  // Drop the cached entitlements so the next read reflects a just-committed subscription change
  // instead of waiting out the 30-minute TTL. The license server reconciles asynchronously via
  // its Stripe webhook, so a stale read here is what otherwise makes a removed product linger.
  const invalidateEntitlements = async (orgId: string): Promise<void> => {
    try {
      await keyStore.deleteItem(KeyStorePrefixes.LicenseEntitlements(orgId));
    } catch (error) {
      logger.error(error, `license-client: failed to invalidate entitlements [orgId=${orgId}]`);
    }
  };

  return { getEntitlements, invalidateEntitlements };
};
