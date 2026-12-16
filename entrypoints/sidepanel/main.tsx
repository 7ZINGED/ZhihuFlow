import React from 'react';
import ReactDOM from 'react-dom/client';
import { Sidepanel } from '../../src/views/Sidepanel';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import '../../src/styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Sidepanel />
    </ErrorBoundary>
  </React.StrictMode>
);
