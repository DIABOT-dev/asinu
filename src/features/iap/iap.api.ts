/**
 * Backend API wrapper for IAP — only the HTTP layer. The native
 * purchasing flow (native store client) lives in iap.service.ts.
 */

import { apiClient } from '../../lib/apiClient';
import i18n from '../../i18n';
import { Platform } from 'react-native';
import type {
  IapProductsResponse,
  IapVerifyRequest,
  IapVerifyResponse,
} from './iap.types';

const PRODUCT_CATALOG_TTL_MS = 5 * 60_000;
const productCatalog = new Map<string, { value: IapProductsResponse; expiresAt: number }>();
const productRequests = new Map<string, Promise<IapProductsResponse>>();

export const iapApi = {
  /**
   * Static catalogue — used by the client to show pricing before StoreKit
   * resolves on slow networks. Public endpoint, no auth required.
   */
  async fetchProducts() {
    const platform = Platform.OS === 'ios' ? 'apple' : 'google';
    const language = i18n.language?.toLowerCase().startsWith('en') ? 'en' : 'vi';
    const key = `${platform}:${language}`;
    const cached = productCatalog.get(key);
    if (cached && cached.expiresAt > Date.now()) { return cached.value; }

    const pending = productRequests.get(key);
    if (pending) { return pending; }
    const request = apiClient<IapProductsResponse>(`/api/iap/products?platform=${platform}`)
      .then((value) => {
        if (value.ok && value.products.length > 0) {
          productCatalog.set(key, { value, expiresAt: Date.now() + PRODUCT_CATALOG_TTL_MS });
        }
        return value;
      })
      .finally(() => productRequests.delete(key));
    productRequests.set(key, request);
    return request;
  },

  /**
   * Send the platform receipt to the backend for verification and activation.
   * Backend verifies with Apple / Google and writes the receipt and household
   * entitlement. Idempotent by
   * transaction_id; replaying the same receipt is safe.
   */
  async verifyReceipt(payload: IapVerifyRequest) {
    return apiClient<IapVerifyResponse>('/api/iap/verify', {
      method: 'POST',
      body: payload,
      timeoutMs: 30000,
    });
  },
};
