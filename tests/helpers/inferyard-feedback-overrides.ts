export interface FakeAdminUploadOverrides {
  failUploadAtCall?: number;
  throwUploadAtCall?: number;
  failAttachmentsUpdate?: boolean;
}

export interface FakeAdminStorageOverrides {
  failStorageRemove?: boolean;
  rollbackResult?: { data: unknown; error: { message: string } | null };
  ticketLookupRow?: Record<string, unknown> | null;
}

export type FakeAdminOverrides = FakeAdminUploadOverrides & FakeAdminStorageOverrides;
