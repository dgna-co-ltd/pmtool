import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { ProductGuard } from '../../common/guards/product.guard';
import { ProjectsModule } from '../projects/projects.module';

@Module({
  imports: [ProjectsModule],
  controllers: [ProductsController],
  providers: [ProductsService, ProductGuard],
  exports: [ProductsService],
})
export class ProductsModule {}
