import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Product } from '@prisma/client';

export const CurrentProduct = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Product => {
    const request = ctx.switchToHttp().getRequest();
    return request.currentProduct;
  },
);
