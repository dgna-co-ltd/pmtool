import { NotFoundException } from '@nestjs/common';
import { ProductResearchService } from './product-research.service';
import { PrismaService } from '../../prisma/prisma.service';

function makeResearch(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'r1',
    organizationId: 'org_1',
    productId: 'prod_1',
    status: 'DRAFT',
    approvedById: null,
    approvedAt: null,
    createdById: 'user_1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('ProductResearchService', () => {
  let prisma: {
    db: {
      productResearch: {
        findUnique: ReturnType<typeof vi.fn>;
        upsert: ReturnType<typeof vi.fn>;
        update: ReturnType<typeof vi.fn>;
      };
    };
  };
  let service: ProductResearchService;

  beforeEach(() => {
    prisma = {
      db: {
        productResearch: {
          findUnique: vi.fn(),
          upsert: vi.fn(),
          update: vi.fn(),
        },
      },
    };
    service = new ProductResearchService(prisma as unknown as PrismaService);
  });

  describe('getOrNull', () => {
    it('returns null when no research doc exists yet', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(null);
      await expect(service.getOrNull('org_1', 'prod_1')).resolves.toBeNull();
    });

    it('returns null (not the row) when the doc belongs to a different organization', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(
        makeResearch({ organizationId: 'org_OTHER' }),
      );
      await expect(service.getOrNull('org_1', 'prod_1')).resolves.toBeNull();
    });

    it('returns the doc when it belongs to the given organization', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(makeResearch());
      await expect(service.getOrNull('org_1', 'prod_1')).resolves.toMatchObject(
        { id: 'r1' },
      );
    });
  });

  describe('upsert', () => {
    it('explicitly sets organizationId in the create branch (extension does not auto-inject it for upsert)', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(null);
      prisma.db.productResearch.upsert.mockResolvedValue(makeResearch());

      await service.upsert('org_1', 'prod_1', 'user_1', {
        sponsorName: 'CEO',
      });

      expect(prisma.db.productResearch.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            organizationId: 'org_1',
            productId: 'prod_1',
            createdById: 'user_1',
          }),
        }),
      );
    });

    it('reverts status to DRAFT and clears approval when editing an already-approved doc', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(
        makeResearch({
          status: 'APPROVED',
          approvedById: 'user_2',
          approvedAt: new Date(),
        }),
      );
      prisma.db.productResearch.upsert.mockResolvedValue(makeResearch());

      await service.upsert('org_1', 'prod_1', 'user_1', {
        sponsorName: 'New CEO',
      });

      expect(prisma.db.productResearch.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            status: 'DRAFT',
            approvedById: null,
            approvedAt: null,
          }),
        }),
      );
    });

    it('does not touch status/approval fields when editing a DRAFT doc', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(
        makeResearch({ status: 'DRAFT' }),
      );
      prisma.db.productResearch.upsert.mockResolvedValue(makeResearch());

      await service.upsert('org_1', 'prod_1', 'user_1', {
        sponsorName: 'CEO',
      });

      const call = prisma.db.productResearch.upsert.mock.calls[0][0];
      expect(call.update).not.toHaveProperty('status');
    });
  });

  describe('approve', () => {
    it('throws NotFoundException when no research doc exists yet', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(null);
      await expect(
        service.approve('org_1', 'prod_1', 'user_1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('sets status APPROVED with the approving user and a timestamp', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(makeResearch());
      prisma.db.productResearch.update.mockResolvedValue(
        makeResearch({
          status: 'APPROVED',
          approvedById: 'user_1',
          approvedAt: new Date(),
        }),
      );

      await service.approve('org_1', 'prod_1', 'user_1');

      expect(prisma.db.productResearch.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'APPROVED',
            approvedById: 'user_1',
          }),
        }),
      );
    });
  });
});
