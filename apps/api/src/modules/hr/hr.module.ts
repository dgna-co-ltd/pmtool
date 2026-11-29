import { Module } from '@nestjs/common';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import { EmployeesController } from './employees.controller';
import { EmployeesService } from './employees.service';
import { PiiCrypto } from './pii-crypto';

@Module({
  controllers: [DepartmentsController, EmployeesController],
  providers: [DepartmentsService, EmployeesService, PiiCrypto],
  exports: [PiiCrypto],
})
export class HrModule {}
