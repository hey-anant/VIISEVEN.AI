import React from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import SideBarFooter from "./SideBarFooter";
import { Button } from "../ui/button";
import { MessageCircleCode } from "lucide-react";
import WorkspaceHistory from "./WorkspaceHistory";
import Link from "next/link";
import Logo from "./Logo";

function AppSideBar() {
  return (
    <Sidebar className="z-50">
      <SidebarHeader className="p-5">
        <div className="flex items-center justify-between gap-2">
          <Logo />
          <SidebarTrigger
            className="text-muted-foreground hover:text-foreground cursor-pointer"
            title="Toggle Sidebar (Ctrl+B)"
          />
        </div>
        <Link href="/">
          <Button className="mt-3 w-full">
            <MessageCircleCode /> Start new chat
          </Button>
        </Link>
      </SidebarHeader>
      <SidebarContent className="p-5 ">
        <WorkspaceHistory />
        <SidebarGroup />
      </SidebarContent>
      <SidebarFooter>
        <SideBarFooter />
      </SidebarFooter>
    </Sidebar>
  );
}

export default AppSideBar;
