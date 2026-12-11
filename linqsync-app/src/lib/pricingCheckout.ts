import type { NavigateFunction } from 'react-router-dom';
import type { User } from '../types/database';

/** Free join: signup or dashboard for existing members. */
export async function beginFreeJoinFlow(
  user: User | null | undefined,
  navigate: NavigateFunction,
): Promise<{ error?: string }> {
  if (user) {
    navigate('/dashboard');
    return {};
  }
  navigate('/signup');
  return {};
}
