import { ProductResearch, User } from '@prisma/client';
import { ProductResearchDto } from '@pmtool/shared-types';
import { fromRichText } from '../tasks/rich-text.util';

type ProductResearchWithRelations = ProductResearch & {
  productOwner?: Pick<User, 'id' | 'fullName' | 'avatarUrl'> | null;
  approvedBy?: Pick<User, 'id' | 'fullName' | 'avatarUrl'> | null;
};

export function toProductResearchDto(
  research: ProductResearchWithRelations,
): ProductResearchDto {
  return {
    id: research.id,
    organizationId: research.organizationId,
    productId: research.productId,
    background: fromRichText(research.background),
    researchFindings: fromRichText(research.researchFindings),
    proposedSolution: fromRichText(research.proposedSolution),
    alternativesConsidered: fromRichText(research.alternativesConsidered),
    timelineSummary: research.timelineSummary,
    budgetSummary: research.budgetSummary,
    assumptions: fromRichText(research.assumptions),
    constraints: fromRichText(research.constraints),
    sponsorName: research.sponsorName,
    productOwnerId: research.productOwnerId,
    productOwner: research.productOwner
      ? {
          id: research.productOwner.id,
          fullName: research.productOwner.fullName,
          avatarUrl: research.productOwner.avatarUrl,
        }
      : null,
    status: research.status,
    approvedById: research.approvedById,
    approvedBy: research.approvedBy
      ? {
          id: research.approvedBy.id,
          fullName: research.approvedBy.fullName,
          avatarUrl: research.approvedBy.avatarUrl,
        }
      : null,
    approvedAt: research.approvedAt?.toISOString() ?? null,
    createdById: research.createdById,
    createdAt: research.createdAt.toISOString(),
    updatedAt: research.updatedAt.toISOString(),
  };
}
