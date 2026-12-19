import { createContext, useContext } from 'react';

/** Unread counts, polled once in App and read by the menu (side menu and desktop sidebar). */
export const UnreadContext = createContext<{ messages: number; notifications: number }>({ messages: 0, notifications: 0 });
export const useUnread = () => useContext(UnreadContext);
