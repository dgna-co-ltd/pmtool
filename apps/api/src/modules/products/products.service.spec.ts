import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Product } from '@prisma/client';
import { ProductsService } from './products.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod_1',
    organizationId: 'org_1',
    key: 'CRM',
    name: 'CRM Suite',
    description: null,
    status: 'ACTIVE',
    createdById: 'user_1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeResearch(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'r1',
    organizationId: 'org_1',
    productId: 'prod_1',
    status: 'DRAFT',
    ...overrides,
  };
}

describe('ProductsService', () => {
  let prisma: {
    db: {
      product: {
        findUnique: ReturnType<typeof vi.fn>;
        findMany: ReturnType<typeof vi.fn>;
        create: ReturnType<typeof vi.fn>;
        update: ReturnType<typeof vi.fn>;
      };
      productResearch: { findUnique: ReturnType<typeof vi.fn> };
      project: {
        findMany: ReturnType<typeof vi.fn>;
        update: ReturnType<typeof vi.fn>;
      };
    };
  };
  let projectsService: { create: ReturnType<typeof vi.fn> };
  let service: ProductsService;

  beforeEach(() => {
    prisma = {
      db: {
        product: {
          findUnique: vi.fn(),
          findMany: vi.fn(),
          create: vi.fn(),
          update: vi.fn(),
        },
        productResearch: { findUnique: vi.fn() },
        project: { findMany: vi.fn(), update: vi.fn() },
      },
    };
    projectsService = { create: vi.fn() };
    service = new ProductsService(
      prisma as unknown as PrismaService,
      projectsService as unknown as ProjectsService,
    );
  });

  describe('create', () => {
    it('rejects a duplicate key within the organization', async () => {
      prisma.db.product.findUnique.mockResolvedValue(makeProduct());
      await expect(
        service.create('org_1', 'user_1', { key: 'CRM', name: 'CRM Suite' }),
      ).rejects.toThrow(ConflictException);
    });

    it('creates the product when the key is free', async () => {
      prisma.db.product.findUnique.mockResolvedValue(null);
      prisma.db.product.create.mockResolvedValue(makeProduct());
      const result = await service.create('org_1', 'user_1', {
        key: 'CRM',
        name: 'CRM Suite',
      });
      expect(result).toMatchObject({ id: 'prod_1' });
    });
  });

  describe('findByKeyOrThrow', () => {
    it('throws NotFoundException when missing', async () => {
      prisma.db.product.findUnique.mockResolvedValue(null);
      await expect(service.findByKeyOrThrow('org_1', 'NOPE')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('spawnProject', () => {
    it('rejects when no research doc exists yet', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(null);
      await expect(
        service.spawnProject('org_1', makeProduct(), 'user_1', {
          key: 'CRMAPP',
          name: 'CRM App',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(projectsService.create).not.toHaveBeenCalled();
    });

    it('rejects when the research doc is still DRAFT', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(
        makeResearch({ status: 'DRAFT' }),
      );
      await expect(
        service.spawnProject('org_1', makeProduct(), 'user_1', {
          key: 'CRMAPP',
          name: 'CRM App',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(projectsService.create).not.toHaveBeenCalled();
    });

    it('creates the project and links it back to the product once research is APPROVED', async () => {
      prisma.db.productResearch.findUnique.mockResolvedValue(
        makeResearch({ status: 'APPROVED' }),
      );
      projectsService.create.mockResolvedValue({ id: 'proj_1', key: 'CRMAPP' });
      prisma.db.project.update.mockResolvedValue({
        id: 'proj_1',
        key: 'CRMAPP',
        productId: 'prod_1',
      });

      const result = await service.spawnProject(
        'org_1',
        makeProduct(),
        'user_1',
        { key: 'CRMAPP', name: 'CRM App' },
      );

      expect(projectsService.create).toHaveBeenCalledWith('org_1', 'user_1', {
        key: 'CRMAPP',
        name: 'CRM App',
        description: undefined,
      });
      expect(prisma.db.project.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'proj_1' },
          data: { productId: 'prod_1' },
        }),
      );
      expect(result).toMatchObject({ productId: 'prod_1' });
    });
  });
});
