import { Module } from '@nestjs/common'
import { ProjectsModule } from '../projects/projects.module'
import { SourcemapsController } from './sourcemaps.controller'
import { SourcemapsService } from './sourcemaps.service'
import { UploadTokenGuard } from './upload-token.guard'

@Module({
  imports: [ProjectsModule],
  controllers: [SourcemapsController],
  providers: [SourcemapsService, UploadTokenGuard],
  exports: [SourcemapsService],
})
export class SourcemapsModule {}
