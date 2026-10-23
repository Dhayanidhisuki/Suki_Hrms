import { createGetHandler, createUpdateHandler, createDeleteHandler } from '@/lib/recruitment/crud-factory';
import { interviewTypeSchema } from '@/lib/validations/recruitment';

export const GET = createGetHandler('interviewType');
export const PUT = createUpdateHandler('interviewType', interviewTypeSchema, { uniqueField: 'typeCode', autoCode: { field: 'typeCode', prefix: 'TYP' } });
export const DELETE = createDeleteHandler('interviewType');

