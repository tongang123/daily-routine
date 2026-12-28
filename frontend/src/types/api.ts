export type Category = 'study' | 'work' | 'todo' | 'other';

export interface User {
  id: number;
  name: string;
  email: string;
  timezone: string;
}

export interface Routine {
  id: number;
  title: string;
  category: Category;
  notes: string | null;
  start_time: string;
  end_time: string;
  days_of_week: number[];
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface TodayBlock extends Routine {
  starts_at: string;
  ends_at: string;
  completed_at: string | null;
}

export interface TodayResponse {
  date: string;
  weekday: number;
  timezone: string;
  server_now: string;
  blocks: TodayBlock[];
  completed_count: number;
  total_count: number;
}

export interface PushConfig {
  public_key: string;
}

export interface PushStatus {
  device_count: number;
  current_endpoint_registered: boolean;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface RoutinePayload {
  title: string;
  category: Category;
  notes: string | null;
  start_time: string;
  end_time: string;
  days_of_week: number[];
  is_active: boolean;
}

export interface CompletionResponse {
  routine_id: number;
  date: string;
  completed_at: string;
}

export interface PushTestResult {
  sent: number;
  failed: number;
  total: number;
}

export interface SimpleMessage {
  message: string;
}
