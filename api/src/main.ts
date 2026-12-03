import 'dotenv/config'
import { ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import * as express from 'express'
import { AppModule } from './app.module'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  app.enableCors({
    origin: true,
    methods: ['POST', 'GET'],
    allowedHeaders: ['Content-Type', 'X-Public-Key', 'X-Admin-Token'],
  })
  // Source-map upload: the whole body is the .map JSON, often several MB.
  // Mounted before the global parsers so it wins regardless of Content-Type
  // (body-parser skips a request whose body was already read).
  app.use('/v1/sourcemaps', express.raw({ type: () => true, limit: '20mb' }))
  // Protobuf ingest arrives as raw bytes — capture the body as a Buffer for
  // these content types. JSON requests are untouched (default json parser).
  app.use(
    express.raw({
      type: ['application/x-protobuf', 'application/octet-stream'],
      limit: '1mb',
    }),
  )
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))
  await app.listen(process.env.PORT ?? 3040)
}

bootstrap()
