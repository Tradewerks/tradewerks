import z from "zod";
import type { Layout } from "react-grid-layout";
import type { ReportCategoryId } from "./reports";
import type { DispatcherNotificationType } from "./notifications";

export type ReportLayoutEntry = { order: string[]; hidden: string[] };
export type ReportLayoutId = ReportCategoryId | "favorite";
export type ReportLayout = Partial<Record<ReportLayoutId, ReportLayoutEntry>>;

// ============================================================================
// INTERFACES
// ============================================================================

export interface Dispatcher {
  id: string;
  organization_id: string | null;
  role: string;
  name: string;
  email: string;
  phone: string | null;
  title: string;
  description: string;
  last_login: string;
  deactivated_at: string | null;
  email_verified_at: Date | null;
  email_verification_token: string | null;
  role_id: string | null;
  organization_role: { id: string; name: string } | null;
  permissions: string[];
  theme: "dark" | "light" | "system";
  muted_notification_types: DispatcherNotificationType[];
  dashboard_layout: Layout | null;
  report_layout: ReportLayout | null;
  kpi_layout: Layout | null;
  mfaEnabled?: boolean;
  _count?: {
    created_quotes: number;
    created_invoices: number;
    created_requests: number;
    created_recurring_plans: number;
    managed_projects: number;
  };
}

export interface CreateDispatcherInput {
  organization_id?: string;
  name: string;
  email: string;
  phone?: string;
  password?: string;
  title: string;
  description: string;
  organization_role_id?: string | null;
}
 
export interface UpdateDispatcherInput {
  name?: string;
  email?: string;
  phone?: string | null;
  title?: string;
  description?: string;
  theme?: "dark" | "light" | "system";
  muted_notification_types?: DispatcherNotificationType[];
  dashboard_layout?: Layout | null;
  report_layout?: ReportLayout | null;
  kpi_layout?: Layout | null;
}
 
export interface ChangeDispatcherPasswordInput {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

// ============================================================================
// SCHEMAS
// ============================================================================

export const CreateDispatcherSchema = z.object({
	organization_id: z.string().uuid("Invalid organization ID").optional(),
	name: z.string().min(1, "Required"),
	email: z.string().trim().min(1, "Required").email("Invalid email"),
	phone: z.string().min(1, "Required").optional(),
	password: z.string().min(8, "Min 8 characters").optional(),
	title: z.string().min(1, "Required"),
	description: z.string().default(""),
	organization_role_id: z.string().uuid("Invalid role ID").nullable().optional(),
});
