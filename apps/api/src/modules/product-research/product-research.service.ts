import { Injectable, NotFoundException } from '@nestjs/common';
import { ProductResearch } from '@prisma/client';
import { UpsertProductResearchInput } from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { assertOrgMembers } from '../../common/guards/org-members.util';
import { toRichText } from '../tasks/rich-text.util';

const RELATIONS_INCLUDE = {
  productOwner: { select: { id: true, fullName: true, avatarUrl: true } },
  approvedBy: { select: { id: true, fullName: true, avatarUrl: true } },
} as const;

@Injectable()
export class ProductResearchService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrNull(organizationId: string, productId: string) {
    const research = await this.prisma.db.productResearch.findUnique({
      where: { productId },
      include: RELATIONS_INCLUDE,
    });
    if (!research || research.organizationId !== organizationId) return null;
    return research;
  }

  async upsert(
    organizationId: string,
    productId: string,
    userId: string,
    input: UpsertProductResearchInput,
  ) {
    await assertOrgMembers(this.prisma, organizationId, [input.productOwnerId]);
    const existing = await this.prisma.db.productResearch.findUnique({
      where: { productId },
    });
    // Editing an already-approved doc invalidates the approval — the
    // sign-off no longer covers whatever changed underneath it.
    const revertsApproval = existing?.status === 'APPROVED';

    const fields = {
      background:
        input.background !== undefined
          ? toRichText(input.background)
          : undefined,
      researchFindings:
        input.researchFindings !== undefined
          ? toRichText(input.researchFindings)
          : undefined,
      proposedSolution:
        input.proposedSolution !== undefined
          ? toRichText(input.proposedSolution)
          : undefined,
      alternativesConsidered:
        input.alternativesConsidered !== undefined
          ? toRichText(input.alternativesConsidered)
          : undefined,
      timelineSummary: input.timelineSummary,
      budgetSummary: input.budgetSummary,
      assumptions:
        input.assumptions !== undefined
          ? toRichText(input.assumptions)
          : undefined,
      constraints:
        input.constraints !== undefined
          ? toRichText(input.constraints)
          : undefined,
      sponsorName: input.sponsorName,
      productOwnerId: input.productOwnerId,
    };

    const research = await this.prisma.db.productResearch.upsert({
      where: { productId },
      // The tenant-scoping extension does NOT auto-inject organizationId into
      // upsert's `create` branch (only into `where`, for matching) — must be
      // explicit here or this silently creates an unscoped row.
      create: {
        organizationId,
        productId,
        createdById: userId,
        ...fields,
      },
      update: {
        ...fields,
        ...(revertsApproval
          ? { status: 'DRAFT' as const, approvedById: null, approvedAt: null }
          : {}),
      },
      include: RELATIONS_INCLUDE,
    });

    return research;
  }

  async approve(
    organizationId: string,
    productId: string,
    userId: string,
  ): Promise<ProductResearch> {
    const existing = await this.prisma.db.productResearch.findUnique({
      where: { productId },
    });
    if (!existing || existing.organizationId !== organizationId) {
      throw new NotFoundException(
        'Chưa có văn bản nghiên cứu & thiết kế để phê duyệt — hãy lưu văn bản trước.',
      );
    }

    return this.prisma.db.productResearch.update({
      where: { productId },
      data: {
        status: 'APPROVED',
        approvedById: userId,
        approvedAt: new Date(),
      },
      include: RELATIONS_INCLUDE,
    });
  }
}
