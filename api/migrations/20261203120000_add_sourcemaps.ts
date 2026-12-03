import { randomBytes } from 'node:crypto'
import type { Knex } from 'knex'

// Source maps for de-minifying production stacks. One row per minified file
// per release (`release` = the app_version the client reports). Maps are
// uploaded from CI with the project's secret `upload_token` — the public
// `pk_` key ships to browsers, so it can't authorize uploads.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('sourcemaps', (table) => {
    table.increments('id').primary()
    table
      .integer('project_id')
      .notNullable()
      .references('id')
      .inTable('projects')
      .onDelete('CASCADE')
    table.string('release', 50).notNullable()
    // Basename of the minified file the map belongs to, e.g. `index-abc123.js`
    table.string('file', 255).notNullable()
    table.text('content').notNullable()
    table.integer('size').notNullable()
    table
      .timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now())
    table.unique(['project_id', 'release', 'file'])
  })

  await knex.schema.alterTable('projects', (table) => {
    table.string('upload_token', 60).nullable().unique()
  })
  const projects = await knex('projects').select('id')
  for (const p of projects) {
    await knex('projects')
      .where({ id: p.id })
      .update({ upload_token: `ut_${randomBytes(24).toString('hex')}` })
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('projects', (table) => {
    table.dropColumn('upload_token')
  })
  await knex.schema.dropTableIfExists('sourcemaps')
}
