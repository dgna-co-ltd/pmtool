import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Resolves the `:productKey` route param to a Product scoped to the
 * already-resolved organization, and attaches `req.currentProduct`. Must run
 * after OrgMembershipGuard (needs `req.currentOrg`). No per-product
 * membership/visibility concept exists yet — unlike ProjectGuard, every org
 * member can see every product.
 */
@Injectable()
export class ProductGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const productKey: string | undefined = req.params?.productKey;
    if (!productKey) {
      throw new NotFoundException('Missing product in route');
    }

    const product = await this.prisma.db.product.findUnique({
      where: {
        organizationId_key: {
          organizationId: req.currentOrg.organization.id,
          key: productKey,
        },
      },
    });
    if (!product) {
      throw new NotFoundException('Không tìm thấy sản phẩm/dịch vụ');
    }

    req.currentProduct = product;
    return true;
  }
}
