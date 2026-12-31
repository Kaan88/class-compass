import { useQuery } from '@tanstack/react-query';
import { adminDesignAvailability, teacherDesignAvailability } from '../../../shared/contracts/themeDesigns.ts';
import { call } from '../../lib/api.ts';

export const availabilityKey = (role: 'admin' | 'teacher') => ['sensitive', 'theme-design-availability', role];

export function useDesignAvailability(role: 'admin' | 'teacher', enabled = true) {
  return useQuery({ queryKey: availabilityKey(role), enabled, retry: false,
    refetchInterval: (q) => q.state.error ? 6000 : false,
    queryFn: () => role === 'admin' ? call(adminDesignAvailability, {}) : call(teacherDesignAvailability, {}) });
}
