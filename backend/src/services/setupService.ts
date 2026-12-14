import mongoose from 'mongoose';
import {
  AI_FIELDS,
  AI_IN_MY_FIELD_DOMAIN,
  INTERNSHIP_DOMAINS,
  SLOT_CAPACITY,
} from '@dv/shared';
import {
  ALL_MODELS,
  AiFieldModel,
  DomainModel,
  RotationStateModel,
  SystemSettingsModel,
} from '../models/index.js';
import { env } from '../config/env.js';
import { DEFAULT_FAQS, DEFAULT_PRIVACY_POLICY, DEFAULT_TERMS } from './defaultContent.js';

/**
 * Database-level validators that hold even if application code is wrong.
 * slot_inventory.reservedSeats can never leave 0..2.
 */
const COLLECTION_VALIDATORS: Record<string, Record<string, unknown>> = {
  slot_inventory: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['date', 'slotId', 'reservedSeats', 'maximumCapacity'],
      properties: {
        date: { bsonType: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        slotId: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: 8 },
        reservedSeats: { bsonType: ['int', 'long', 'double'], minimum: 0, maximum: SLOT_CAPACITY },
        maximumCapacity: { bsonType: ['int', 'long', 'double'], minimum: 1, maximum: SLOT_CAPACITY },
      },
    },
  },
  interview_evaluations: {
    $jsonSchema: {
      bsonType: 'object',
      properties: {
        marks: { bsonType: ['int', 'long', 'double', 'null'], minimum: 0, maximum: 100 },
      },
    },
  },
};

/** Create collections, install validators and build every index (idempotent). */
export async function syncSchema(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database not connected');
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));

  for (const model of ALL_MODELS) {
    const name = model.collection.collectionName;
    const validator = COLLECTION_VALIDATORS[name];
    let created = false;
    if (!existing.has(name)) {
      try {
        await db.createCollection(name, validator ? { validator, validationLevel: 'strict', validationAction: 'error' } : {});
        created = true;
      } catch (err) {
        // Mongoose may auto-create the collection concurrently (autoCreate); fall through to collMod.
        if ((err as { code?: number }).code !== 48 /* NamespaceExists */) throw err;
      }
    }
    if (!created && validator) {
      await db.command({ collMod: name, validator, validationLevel: 'strict', validationAction: 'error' });
    }
    await (model as mongoose.Model<unknown>).syncIndexes();
  }
}

/**
 * Seed reference data. Safe to run repeatedly: existing documents are never
 * overwritten (admin edits are preserved); only missing records are inserted.
 */
export async function seedReferenceData(): Promise<{ domains: number; fields: number }> {
  let domains = 0;
  let fields = 0;

  const allDomains = [
    ...INTERNSHIP_DOMAINS.map((d, i) => ({ ...d, category: 'internship' as const, sortOrder: i })),
    { ...AI_IN_MY_FIELD_DOMAIN, category: 'ai_in_my_field' as const, sortOrder: 100 },
  ];
  for (const d of allDomains) {
    const r = await DomainModel.updateOne(
      { slug: d.slug },
      {
        $setOnInsert: {
          slug: d.slug,
          name: d.name,
          description: d.description,
          icon: d.icon,
          category: d.category,
          sortOrder: d.sortOrder,
          isActive: true,
          eligibleInterviewerIds: [],
          requiredInterviewerCount: d.requiredInterviewerCount,
        },
      },
      { upsert: true },
    );
    domains += r.upsertedCount;
  }

  for (const [i, f] of AI_FIELDS.entries()) {
    const r = await AiFieldModel.updateOne(
      { slug: f.slug },
      { $setOnInsert: { slug: f.slug, name: f.name, sortOrder: i, isActive: true } },
      { upsert: true },
    );
    fields += r.upsertedCount;
  }

  await RotationStateModel.updateOne(
    { key: 'global' },
    { $setOnInsert: { key: 'global', nextInterviewerPosition: 0, version: 0, lastAssignedInterviewerId: null } },
    { upsert: true },
  );

  const e = env();
  await SystemSettingsModel.updateOne(
    { key: 'global' },
    {
      $setOnInsert: {
        key: 'global',
        companyName: e.COMPANY_NAME,
        companyEmail: e.COMPANY_EMAIL ?? null,
        companyPhone: e.COMPANY_PHONE ?? null,
        // Never invented: null until configured via env or the admin panel.
        officeAddress: e.OFFICE_ADDRESS ?? null,
        officeMapUrl: e.OFFICE_MAP_URL ?? null,
        about: {
          heading: 'About DATA VIDWAN',
          body:
            'DATA VIDWAN offers internships where students and early-career professionals work on practical, ' +
            'real-world projects. [Placeholder — the administrator should replace this with verified company information.]',
          isPlaceholder: true,
        },
        faqs: DEFAULT_FAQS,
        privacyPolicy: DEFAULT_PRIVACY_POLICY,
        termsAndConditions: DEFAULT_TERMS,
        dataRetentionMonths: 12,
      },
    },
    { upsert: true },
  );

  return { domains, fields };
}
