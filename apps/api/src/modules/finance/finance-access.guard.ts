import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { hasFinanceAccess } from '@pmtool/shared-types';
import { CurrentOrgContext } from '../../common/decorators/current-org.decorator';

/**
 * Lets through owners, admins and members granted finance access; everyone else gets 403.
 * Must run after OrgMembershipGuard (needs `req.currentOrg`).
 */
@Injectable()
export class FinanceAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const org: CurrentOrgContext | undefined = context
      .switchToHttp()
      .getRequest().currentOrg;
    if (!org || !hasFinanceAccess(org.role, org.financeAccess)) {
      throw new ForbiddenException('Bạn không có quyền xem tài chính');
    }
    return true;
  }
}
