import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { ProjectsService } from '../projects/projects.service'

/**
 * CI auth for source-map uploads: `Authorization: Bearer ut_...` or
 * `X-Upload-Token`. Deliberately NOT the public `pk_` key — that one ships in
 * every browser bundle, so anyone could overwrite a project's maps with it.
 */
@Injectable()
export class UploadTokenGuard implements CanActivate {
  constructor(private readonly projects: ProjectsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest()
    const header = req.headers.authorization
    const token =
      typeof header === 'string' && header.startsWith('Bearer ')
        ? header.slice(7).trim()
        : req.headers['x-upload-token']
    if (typeof token !== 'string' || !token.startsWith('ut_')) {
      throw new UnauthorizedException('Missing upload token')
    }
    const project = await this.projects.findByUploadToken(token)
    if (!project) throw new UnauthorizedException('Invalid upload token')
    req.project = project
    return true
  }
}
