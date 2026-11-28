import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Product, Project } from '@prisma/client';
import { CreateProductInput, UpdateProductInput } from '@pmtool/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
  ) {}

  async create(
    organizationId: string,
    createdById: string,
    input: CreateProductInput,
  ): Promise<Product> {
    const existing = await this.prisma.db.product.findUnique({
      where: { organizationId_key: { organizationId, key: input.key } },
    });
    if (existing) {
      throw new ConflictException(
        'Mã sản phẩm/dịch vụ đã tồn tại trong tổ chức này',
      );
    }
    return this.prisma.db.product.create({
      data: {
        organizationId,
        key: input.key,
        name: input.name,
        description: input.description,
        createdById,
      },
    });
  }

  async list(organizationId: string): Promise<Product[]> {
    return this.prisma.db.product.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findByKeyOrThrow(
    organizationId: string,
    key: string,
  ): Promise<Product> {
    const product = await this.prisma.db.product.findUnique({
      where: { organizationId_key: { organizationId, key } },
    });
    if (!product) {
      throw new NotFoundException('Không tìm thấy sản phẩm/dịch vụ');
    }
    return product;
  }

  async update(
    organizationId: string,
    productId: string,
    input: UpdateProductInput,
  ): Promise<Product> {
    return this.prisma.db.product.update({
      where: { id: productId },
      data: {
        name: input.name,
        description: input.description,
        status: input.status,
      },
    });
  }

  async listProjects(organizationId: string, productId: string) {
    return this.prisma.db.project.findMany({
      where: { organizationId, productId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Only allowed once the product's research/design doc has been approved. */
  async spawnProject(
    organizationId: string,
    product: Product,
    createdById: string,
    input: { key: string; name: string; description?: string },
  ): Promise<Project> {
    const research = await this.prisma.db.productResearch.findUnique({
      where: { productId: product.id },
    });
    if (!research || research.organizationId !== organizationId) {
      throw new BadRequestException(
        'Chưa có văn bản nghiên cứu & thiết kế — hãy soạn và phê duyệt trước khi tạo dự án triển khai',
      );
    }
    if (research.status !== 'APPROVED') {
      throw new BadRequestException(
        'Văn bản nghiên cứu & thiết kế chưa được phê duyệt — hãy phê duyệt trước khi tạo dự án triển khai',
      );
    }

    const project = await this.projectsService.create(
      organizationId,
      createdById,
      {
        key: input.key,
        name: input.name,
        description: input.description,
      },
    );
    return this.prisma.db.project.update({
      where: { id: project.id },
      data: { productId: product.id },
    });
  }
}
