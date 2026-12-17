import { customType } from 'drizzle-orm/pg-core';

/** bytea <-> Buffer (o drizzle-kit não infere bytea). */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});
