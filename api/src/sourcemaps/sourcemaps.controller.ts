import {
  BadRequestException,
  Controller,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common'
import type { Project } from '../projects/projects.service'
import { SourcemapsService } from './sourcemaps.service'
import { UploadTokenGuard } from './upload-token.guard'

const RELEASE_RE = /^[\w.+-]{1,50}$/
const FILE_RE = /^[\w.@+-]{1,255}$/

@Controller('v1')
export class SourcemapsController {
  constructor(private readonly sourcemaps: SourcemapsService) {}

  /**
   * Upload one map: raw `.map` JSON as the body (any content type — main.ts
   * mounts a raw parser for this route), `release` = the app_version the
   * client reports, `file` = basename of the minified file (`index-abc.js`,
   * a trailing `.map` is stripped).
   */
  @Post('sourcemaps')
  @UseGuards(UploadTokenGuard)
  async upload(
    @Req() req: { project: Project; body: unknown },
    @Query('release') release?: string,
    @Query('file') file?: string,
  ) {
    if (!release || !RELEASE_RE.test(release)) {
      throw new BadRequestException('Invalid or missing ?release=')
    }
    if (!file || !FILE_RE.test(file)) {
      throw new BadRequestException('Invalid or missing ?file= (basename only)')
    }
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      throw new BadRequestException('Empty body — send the .map file contents')
    }
    return this.sourcemaps.store(
      req.project.id,
      release,
      file,
      req.body.toString('utf8'),
    )
  }
}
