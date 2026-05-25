import { Routes, Route } from 'react-router-dom';
import { Sidebar } from './components/Sidebar';
import Dashboard from './pages/Dashboard';
import Appointments from './pages/Appointments';
import Finance from './pages/Finance';
import Leads from './pages/Leads';
import Settings from './pages/Settings';
import Flows from './pages/Flows';
import Database from './pages/Database';
import Gallery from './pages/Gallery';
import Login from './pages/Login';
import SoundNotification from './components/SoundNotification';
import { getCurrentUser } from './api';


export default function App() {
  const user = getCurrentUser();
  const isLoginPage = window.location.pathname === '/login';

  if (!user && !isLoginPage) {
    window.location.href = '/login';
    return null;
  }

  if (isLoginPage) {
    return <Login />;
  }

  return (
    <div className="flex min-h-screen bg-black">
      <SoundNotification />
      <Sidebar />
      <main className="flex-1 p-8 overflow-y-auto">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/appointments" element={<Appointments />} />
          <Route path="/finance" element={<Finance />} />
          <Route path="/leads" element={<Leads />} />
          <Route path="/flows" element={<Flows />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/database" element={<Database />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="/login" element={<Login />} />
        </Routes>
      </main>
    </div>
  );
}


