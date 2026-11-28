import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProductResearchDto, UpsertProductResearchInput } from '@pmtool/shared-types';
import { apiRequest } from '../http-client';

function base(orgSlug: string, productKey: string) {
  return `/api/v1/organizations/${orgSlug}/products/${productKey}`;
}

export const productResearchKeys = {
  detail: (orgSlug: string, productKey: string) =>
    ['organizations', orgSlug, 'products', productKey, 'research'] as const,
};

export function useProductResearch(orgSlug: string | undefined, productKey: string | undefined) {
  return useQuery({
    queryKey: productResearchKeys.detail(orgSlug ?? '', productKey ?? ''),
    queryFn: () => apiRequest<ProductResearchDto | null>(`${base(orgSlug!, productKey!)}/research`),
    enabled: Boolean(orgSlug) && Boolean(productKey),
  });
}

export function useUpsertProductResearch(orgSlug: string | undefined, productKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpsertProductResearchInput) =>
      apiRequest<ProductResearchDto>(`${base(orgSlug!, productKey!)}/research`, {
        method: 'PUT',
        body: input,
      }),
    onSuccess: (research) => {
      queryClient.setQueryData(productResearchKeys.detail(orgSlug ?? '', productKey ?? ''), research);
    },
  });
}

export function useApproveProductResearch(orgSlug: string | undefined, productKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest<ProductResearchDto>(`${base(orgSlug!, productKey!)}/research/approve`, {
        method: 'POST',
      }),
    onSuccess: (research) => {
      queryClient.setQueryData(productResearchKeys.detail(orgSlug ?? '', productKey ?? ''), research);
    },
  });
}
