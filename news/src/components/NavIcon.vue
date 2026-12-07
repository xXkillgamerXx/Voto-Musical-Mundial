<script setup lang="ts">
defineProps<{
  name:
    | 'home'
    | 'charts'
    | 'crown'
    | 'entertainment'
    | 'star'
    | 'series'
    | 'vote'
    | 'user'
    | 'settings'
    | 'shield'
    | 'logout'
    | 'forum'
    | 'search'
    | 'close'
    | 'chevron'
}>()
</script>

<template>
  <svg class="nav-ico" :class="`nav-ico-${name}`" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path v-if="name === 'home'" d="M12 2.8 2.6 11h2.7v9.2h5.1v-5.6h3.2v5.6h5.1V11h2.7z" />
    <path v-else-if="name === 'charts'" d="M3.5 20.5V10.8h4.6v9.7zM9.7 20.5V3.5h4.6v17zM15.9 20.5v-6.4h4.6v6.4z" />
    <path v-else-if="name === 'crown'" d="M2.8 8.2 7.6 12 12 4.8 16.4 12l4.8-3.8-1.9 11H4.7zM5.2 21h13.6v-1.6H5.2z" />
    <path v-else-if="name === 'entertainment'" d="M3.6 9.4h16.8V20H3.6zM3.4 4.6l15.4-2.2.5 3.4L3.9 8z" />
    <path
      v-else-if="name === 'star'"
      d="m12 2.6 2.9 6 6.6.9-4.8 4.6 1.2 6.6-5.9-3.1-5.9 3.1 1.2-6.6L2.5 9.5l6.6-.9z"
    />
    <g v-else-if="name === 'series'">
      <rect x="3.5" y="4.2" width="17" height="3.8" rx="1.4" />
      <rect x="3.5" y="10.1" width="17" height="3.8" rx="1.4" />
      <rect x="3.5" y="16" width="17" height="3.8" rx="1.4" />
    </g>
    <g v-else-if="name === 'vote'">
      <path
        d="M9 3h6v2h3a1.2 1.2 0 0 1 1.2 1.2v13.6A1.2 1.2 0 0 1 18 21H6a1.2 1.2 0 0 1-1.2-1.2V6.2A1.2 1.2 0 0 1 6 5h3zm1.7 1.6v1.2h2.6V4.6z"
        fill-rule="evenodd"
      />
      <path class="nav-ico-cut" d="m8.4 13.2 2.5 2.5 4.7-5" />
    </g>
    <g v-else-if="name === 'user'">
      <circle cx="12" cy="7.8" r="4.2" />
      <path d="M3.8 21c0-4.5 3.6-7.2 8.2-7.2s8.2 2.7 8.2 7.2z" />
    </g>
    <path
      v-else-if="name === 'settings'"
      d="M19.4 13.2a7.6 7.6 0 0 0 0-2.4l2.1-1.6-2-3.5-2.5 1a7.7 7.7 0 0 0-2-1.2L14.6 3h-4l-.4 2.5a7.7 7.7 0 0 0-2 1.2l-2.5-1-2 3.5 2.1 1.6a7.6 7.6 0 0 0 0 2.4l-2.1 1.6 2 3.5 2.5-1a7.7 7.7 0 0 0 2 1.2l.4 2.5h4l.4-2.5a7.7 7.7 0 0 0 2-1.2l2.5 1 2-3.5zM12.6 15.4a3.4 3.4 0 1 1 0-6.8 3.4 3.4 0 0 1 0 6.8z"
      fill-rule="evenodd"
      transform="translate(-.6 0)"
    />
    <g v-else-if="name === 'shield'">
      <path d="M12 2.4 20 5.4v6.2c0 4.9-3.3 8.6-8 10-4.7-1.4-8-5.1-8-10V5.4z" />
      <path class="nav-ico-cut" d="m8.4 12.1 2.5 2.5 4.7-5" />
    </g>
    <g v-else-if="name === 'forum'">
      <path d="M4 4.5h16a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5h-8l-5 3.5V17H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5z" />
    </g>
    <g v-else-if="name === 'logout'" class="nav-ico-line">
      <path d="M9.5 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3.5" />
      <path d="m16 8 4 4-4 4M20 12H9.5" />
    </g>
    <g v-else-if="name === 'search'" class="nav-ico-line">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16.2 16.2 21 21" />
    </g>
    <g v-else-if="name === 'close'" class="nav-ico-line">
      <path d="m6 6 12 12M18 6 6 18" />
    </g>
    <g v-else-if="name === 'chevron'" class="nav-ico-line">
      <path d="m9 5 7 7-7 7" />
    </g>
  </svg>
</template>

<style>
.nav-ico {
  width: 22px;
  height: 22px;
  flex: none;
  fill: currentColor;
  stroke: none;
}

.nav-ico .nav-ico-cut {
  fill: none;
  stroke: var(--header, #fff);
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nav-ico .nav-ico-line,
.nav-ico.nav-ico-search,
.nav-ico.nav-ico-close,
.nav-ico.nav-ico-chevron,
.nav-ico.nav-ico-logout {
  fill: none;
}

.nav-ico .nav-ico-line {
  stroke: currentColor;
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
