import React from 'react';
import ReactDOM from 'react-dom/client';
import { HistoryView } from '../../src/views/HistoryView';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import '../../src/styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <HistoryView />
    </ErrorBoundary>
  </React.StrictMode>
);
