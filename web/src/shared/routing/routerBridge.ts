import type { NavigateOptions, To } from 'react-router';

type NavigateFn = (to: To, options?: NavigateOptions) => void;

let _navigate: NavigateFn | null = null;

export function registerRouterNavigate(fn: NavigateFn | null): void {
  _navigate = fn;
}

export function navigateViaRouter(to: To, options?: NavigateOptions): boolean {
  if (!_navigate) return false;
  _navigate(to, options);
  return true;
}
