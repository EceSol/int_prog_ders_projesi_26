import type { CertificateKind, EventRole } from '@gamejam/shared';
export interface PublicNotice {
  title: string;
  body: string;
  publishAt: string;
}
export interface Feed {
  manage: boolean;
  /** Yalnızca bu kişiye giden bildirimler: hatırlatmalar ve destek talepleri. */
  personal: {
    id: string;
    title: string;
    body: string;
    link: string | null;
    createdAt: string;
    readAt: string | null;
  }[];
  items: (PublicNotice & {
    id: string;
    targetRoles: EventRole[];
    sendEmail: boolean;
    isPublic: boolean;
    dispatchedAt: string | null;
    notificationId: string | null;
    readAt: string | null;
  })[];
}
export interface Verification {
  kind: CertificateKind;
  eventName: string;
  initials: string;
  status: 'valid' | 'revoked';
  issuedAt: string;
  revokedAt: string | null;
}
export interface Certificate extends Omit<Verification, 'initials'> {
  id: string;
  holderName: string;
  title: string;
  serialNo: string;
  category: string | null;
  rank: number | null;
  version: number;
}
export interface Registry {
  templates: {
    id: string;
    kind: CertificateKind;
    version: number;
    title: string;
    body: string;
    minAttendance: number | null;
  }[];
  items: Certificate[];
}
