'use client';

/**
 * Read only for one employee-profile tab (Admin > Roles → Employee Master tabs).
 * The profile page provides it around the open tab; the tab's components hide
 * their Add / Edit / Delete / Save controls. The server refuses the writes too
 * (src/lib/pageAccess/employeeTabs.ts), so this is only the screen half.
 */

import { createContext, useContext } from 'react';

export const EmployeeTabReadOnlyContext = createContext(false);

export const useEmployeeTabReadOnly = () => useContext(EmployeeTabReadOnlyContext);
