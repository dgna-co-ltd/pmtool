import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateProductInput,
  ProductDto,
  ProjectDto,
  SpawnProjectFromProductInput,
  UpdateProductInput,
} from '@pmtool/shared-types';
import { apiRequest } from '../http-client';

export const productKeys = {
  list: (orgSlug: string) => ['organizations', orgSlug, 'products'] as const,
  detail: (orgSlug: string, productKey: string) =>
    ['organizations', orgSlug, 'products', productKey] as const,
  projects: (orgSlug: string, productKey: string) =>
    ['organizations', orgSlug, 'products', productKey, 'projects'] as const,
};

export function useProducts(orgSlug: string | undefined) {
  return useQuery({
    queryKey: productKeys.list(orgSlug ?? ''),
    queryFn: () => apiRequest<ProductDto[]>(`/api/v1/organizations/${orgSlug}/products`),
    enabled: Boolean(orgSlug),
  });
}

export function useProduct(orgSlug: string | undefined, productKey: string | undefined) {
  return useQuery({
    queryKey: productKeys.detail(orgSlug ?? '', productKey ?? ''),
    queryFn: () => apiRequest<ProductDto>(`/api/v1/organizations/${orgSlug}/products/${productKey}`),
    enabled: Boolean(orgSlug) && Boolean(productKey),
  });
}

export function useCreateProduct(orgSlug: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProductInput) =>
      apiRequest<ProductDto>(`/api/v1/organizations/${orgSlug}/products`, { method: 'POST', body: input }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productKeys.list(orgSlug ?? '') });
    },
  });
}

export function useUpdateProduct(orgSlug: string | undefined, productKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProductInput) =>
      apiRequest<ProductDto>(`/api/v1/organizations/${orgSlug}/products/${productKey}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: (product) => {
      queryClient.setQueryData(productKeys.detail(orgSlug ?? '', productKey ?? ''), product);
      queryClient.invalidateQueries({ queryKey: productKeys.list(orgSlug ?? '') });
    },
  });
}

export function useProductProjects(orgSlug: string | undefined, productKey: string | undefined) {
  return useQuery({
    queryKey: productKeys.projects(orgSlug ?? '', productKey ?? ''),
    queryFn: () =>
      apiRequest<ProjectDto[]>(`/api/v1/organizations/${orgSlug}/products/${productKey}/projects`),
    enabled: Boolean(orgSlug) && Boolean(productKey),
  });
}

export function useSpawnProjectFromProduct(orgSlug: string | undefined, productKey: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SpawnProjectFromProductInput) =>
      apiRequest<ProjectDto>(`/api/v1/organizations/${orgSlug}/products/${productKey}/spawn-project`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: productKeys.projects(orgSlug ?? '', productKey ?? '') });
    },
  });
}
