import React from 'react';
import ReactDOM from 'react-dom/client';
import { Popup } from '../../src/views/Popup';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import '../../src/styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Popup />
    </ErrorBoundary>
  </React.StrictMode>
);
