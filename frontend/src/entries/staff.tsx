import React from 'react';
import ReactDOM from 'react-dom/client';
import StaffApp from '../apps/StaffApp';
import '../index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StaffApp />
  </React.StrictMode>,
);
