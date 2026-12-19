"use client";
import React, { useState } from "react";
import ChatView from "./ChatView";
import CodeView from "./CodeView";

/**
 * Workspace split view containing the collapsible Chat panel and Code/Preview panel.
 */
const WorkspaceView = () => {
  const [showChat, setShowChat] = useState(true);

  return (
    <div className="p-3 pr-5 mt-3">
      <div className="flex flex-col md:flex-row gap-6">
        <div
          className={
            showChat
              ? "w-full md:w-[300px] lg:w-[340px] xl:w-[380px] shrink-0"
              : "hidden"
          }
        >
          <ChatView onHideChat={() => setShowChat(false)} />
        </div>
        <div className="flex-1 min-w-0">
          <CodeView
            showChat={showChat}
            onToggleChat={() => setShowChat((prev) => !prev)}
          />
        </div>
      </div>
    </div>
  );
};

export default WorkspaceView;
