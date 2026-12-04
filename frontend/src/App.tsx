import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { BountyPage } from "./pages/BountyPage";
import { CreatePage } from "./pages/CreatePage";
import { ExplorePage } from "./pages/ExplorePage";
import { MySpacePage } from "./pages/MySpacePage";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<ExplorePage />} />
        <Route path="bounty/:id" element={<BountyPage />} />
        <Route path="create" element={<CreatePage />} />
        <Route path="me" element={<MySpacePage />} />
        <Route path="*" element={<p className="notice error">Page introuvable.</p>} />
      </Route>
    </Routes>
  );
}
