import { useEffect, useRef } from 'react';
import * as Blockly from 'blockly/core';
import {
  MOONLANDER_TOOLBOX,
  createMoonlanderBlocklyTheme,
  ensureMoonlanderBlocksRegistered,
  registerNumberFieldHintListener,
} from '../autopilot/blocks.js';
import {
  extractAutopilotFromWorkspace,
  type BlocklyWorkspaceState,
  type WorkspaceExtractionResult,
} from '../autopilot/serializer.js';
import { readCanvasTheme } from '../utils/canvas.js';

interface AutopilotBlockEditorProps {
  readonly initialBlocklyState: BlocklyWorkspaceState;
  readonly onWorkspaceChange: (
    extraction: WorkspaceExtractionResult,
    blocklyState: BlocklyWorkspaceState,
    isUserEdit: boolean,
  ) => void;
  readonly onInputHintChange?: (hint: string | null) => void;
}

export function AutopilotBlockEditor({
  initialBlocklyState,
  onWorkspaceChange,
  onInputHintChange,
}: AutopilotBlockEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onChangeRef = useRef(onWorkspaceChange);
  onChangeRef.current = onWorkspaceChange;
  const onInputHintRef = useRef(onInputHintChange);
  onInputHintRef.current = onInputHintChange;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    ensureMoonlanderBlocksRegistered();
    const theme = readCanvasTheme();

    const workspace = Blockly.inject(container, {
      toolbox: MOONLANDER_TOOLBOX,
      theme: createMoonlanderBlocklyTheme(theme),
      renderer: 'zelos',
      media: '/blockly-media/',
      sounds: false,
      trashcan: true,
      grid: {
        spacing: 22,
        length: 3,
        colour: theme.borderHairline,
        snap: true,
      },
      zoom: {
        controls: true,
        wheel: true,
        startScale: 0.88,
        maxScale: 1.4,
        minScale: 0.5,
      },
      move: {
        scrollbars: true,
        drag: true,
        wheel: true,
      },
    });

    let isLoading = true;
    try {
      Blockly.Events.disable();
      Blockly.serialization.workspaces.load(initialBlocklyState, workspace);
    } catch {
      workspace.clear();
    } finally {
      Blockly.Events.enable();
      isLoading = false;
    }

    const emitSnapshot = (isUserEdit: boolean) => {
      const extraction = extractAutopilotFromWorkspace(workspace);
      const savedState = Blockly.serialization.workspaces.save(workspace) as Record<
        string,
        unknown
      >;
      onChangeRef.current(extraction, savedState, isUserEdit);
    };

    emitSnapshot(false);

    const listener = (event: Blockly.Events.Abstract) => {
      if (isLoading || event.isUiEvent || workspace.isDragging()) {
        return;
      }
      if (
        event.type === Blockly.Events.BLOCK_CREATE ||
        event.type === Blockly.Events.BLOCK_DELETE ||
        event.type === Blockly.Events.BLOCK_CHANGE ||
        event.type === Blockly.Events.BLOCK_FIELD_INTERMEDIATE_CHANGE ||
        event.type === Blockly.Events.BLOCK_MOVE ||
        event.type === Blockly.Events.FINISHED_LOADING
      ) {
        emitSnapshot(event.type !== Blockly.Events.FINISHED_LOADING);
      }
    };

    workspace.addChangeListener(listener);
    const unregisterHintListener = registerNumberFieldHintListener(workspace, (hint) => {
      onInputHintRef.current?.(hint);
    });

    let disposed = false;
    if (document.fonts) {
      void document.fonts.ready.then(() => {
        if (disposed) {
          return;
        }
        for (const block of workspace.getAllBlocks(false)) {
          block.render();
        }
        Blockly.svgResize(workspace);
      });
    }

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        Blockly.svgResize(workspace);
      });
      observer.observe(container);
    }

    return () => {
      disposed = true;
      onInputHintRef.current?.(null);
      unregisterHintListener();
      observer?.disconnect();
      workspace.removeChangeListener(listener);
      workspace.dispose();
    };
  }, [initialBlocklyState]);

  return (
    <div
      ref={containerRef}
      className="blockly-host"
      role="application"
      aria-label="Конструктор автопилота"
    />
  );
}
